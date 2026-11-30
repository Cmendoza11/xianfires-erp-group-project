/*
  DJYum — checkout, payment and automatic inventory deduction.
  Payment confirmation, transaction recording and stock deduction all happen in
  ONE database transaction: if anything fails, nothing is written, no stock is
  deducted and the order stays payable.
*/
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Op } from "sequelize";
import { stockRequirements } from '../utils/recipes.js';
import { ownsOrder } from "../utils/access.js";
import {
  sequelize,
  Order,
  OrderItem,
  Inventory,
  InventoryMovement,
  RestaurantTable,
  Discount,
  TransactionDiscount,
  Transaction as SaleTransaction,
  Payment,
} from "../models/index.js";
import {
  PosError,
  computeTotals,
  discountAmountFor,
  flashError,
  flashSuccess,
  generateNumber,
  getSettings,
  num,
  round2,
  toInt,
} from "../utils/pos.js";
import { deliverSoon, queueIntegration } from "../utils/erpSync.js";
import { customersInstalled, findCustomer, listActivePromos, quotePromo, searchCustomers } from "../utils/crm.js";
import { ErpApiError } from "../utils/erpClient.js";

const GCASH_QR_PATH = fileURLToPath(new URL("../config/gcash-qr.jpeg", import.meta.url));

export const gcashQrImage = (req, res, next) => {
  res.sendFile(GCASH_QR_PATH, { headers: { "Cache-Control": "private, no-store" } }, (error) => {
    if (error?.code === "ENOENT") return res.sendStatus(404);
    if (error) return next(error);
  });
};

// The customer chosen on the checkout form, checked with the Customer Logs API before the DB
// transaction starts (no transaction waits on another module). undefined = the form did not send
// the field, null = no customer.
const customerFromForm = async (body) => {
  if (!("customerId" in body)) return undefined;
  if (!String(body.customerId || "").trim()) return null;
  const customer = await findCustomer(body.customerId, body.customerName);
  if (!customer) throw new PosError("The selected customer was not found in Customer Logs. Search again or leave it empty.");
  return customer;
};
const customerFields = (customer) =>
  customer === undefined ? {} : { customerId: customer?.customerId ?? null, customerName: customer?.name ?? null };

const promoFields = (promo) =>
  promo
    ? { promoCode: promo.code, promoDiscountAmount: round2(promo.discountAmount) }
    : { promoCode: null, promoDiscountAmount: 0 };

const quotePromoFromForm = async (body, customer, subtotal) => {
  const code = String(body.promoCode || "").trim();
  if (!code) return null;
  if (!customer?.customerId) {
    throw new PosError("Search the registered customer first, then apply the promo code.");
  }
  try {
    const quote = await quotePromo({ code, customerId: customer.customerId, subtotal });
    if (!quote) throw new PosError("That promo code could not be applied.");
    return quote;
  } catch (error) {
    if (error instanceof PosError) throw error;
    if (error instanceof ErpApiError && error.status === 0) {
      throw new PosError("Customer Logs is offline, so the promo cannot be checked. Pay without a promo or try again.");
    }
    throw new PosError(error.message || "That promo code cannot be used on this order.");
  }
};

const PAYMENT_METHODS = ["Cash", "GCash"];
const ACTIVE_ORDER_STATUSES = ["Pending", "Preparing", "Ready"];

const currency = (value, settings) => `${settings.currency}${round2(value).toFixed(2)}`;

const releaseTable = async (tableId, t, excludeOrderId = null) => {
  if (!tableId) return;
  const where = {
    tableId,
    status: { [Op.in]: ACTIVE_ORDER_STATUSES },
  };
  if (excludeOrderId) where.id = { [Op.ne]: excludeOrderId };
  const stillActive = await Order.findOne({ where, transaction: t });
  if (!stillActive) {
    await RestaurantTable.update(
      { status: "Available" },
      { where: { id: tableId }, transaction: t }
    );
  }
};

const loadOrderForCheckout = async (orderId, transaction) => {
  if (!transaction) {
    return Order.findByPk(orderId, {
      include: [
        { model: OrderItem, as: "items" },
        { model: RestaurantTable, as: "table" },
      ],
    });
  }
  // Lock only the order row, then read its items inside the same transaction.
  const locked = await Order.findByPk(orderId, {
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!locked) return null;
  return Order.findByPk(orderId, {
    include: [
      { model: OrderItem, as: "items" },
      { model: RestaurantTable, as: "table" },
    ],
    transaction,
  });
};

const loadCheckoutContext = async (order) => {
  const [tables, discounts, settings] = await Promise.all([
    RestaurantTable.findAll({ order: [["name", "ASC"]] }),
    Discount.findAll({ where: { status: "active" }, order: [["name", "ASC"]] }),
    getSettings(),
  ]);
  const subtotal = round2(order.items?.reduce((sum, item) => sum + num(item.subtotal), 0) ?? 0);
  return { tables, discounts, settings, subtotal };
};

export const checkoutPage = async (req, res, next) => {
  const orderId = toInt(req.params.orderId);
  try {
    const order = await loadOrderForCheckout(orderId, null);
    if (!order) {
      flashError(req, "Order not found.");
      return res.redirect("/pos/terminal");
    }
    if (order.status !== "Pending") {
      flashError(req, `Order ${order.orderNumber} is ${order.status.toLowerCase()} and cannot be checked out.`);
      return res.redirect(`/pos/orders/${order.id}`);
    }
    if (!ownsOrder(req.user, order)) {
      flashError(req, "You can only check out your own orders.");
      return res.redirect("/pos/orders");
    }
    if (!order.items?.length) {
      flashError(req, "This order has no items.");
      return res.redirect("/pos/terminal");
    }

    const customersEnabled = await customersInstalled();
    const [context, promos] = await Promise.all([
      loadCheckoutContext(order),
      customersEnabled ? listActivePromos() : null,
    ]);
    const selectedDiscount = order.discountId
      ? context.discounts.find((discount) => discount.id === order.discountId)
      : null;
    const discountAmount = discountAmountFor(selectedDiscount, context.subtotal)
      + num(order.promoDiscountAmount);
    const totals = computeTotals(context.subtotal, discountAmount, context.settings);

    return res.render("pos/checkout", {
      title: `Checkout ${order.orderNumber}`,
      active: "terminal",
      order: order.toJSON(),
      totals,
      discountAmount,
      selectedDiscountId: selectedDiscount?.id ?? null,
      tables: context.tables,
      discounts: context.discounts,
      posSettings: context.settings,
      selectedPaymentMethod: req.session.orderPaymentMethods?.[order.id] || 'Cash',
      hasGcashQr: existsSync(GCASH_QR_PATH),
      customersEnabled,
      promos,
      promosUnavailable: customersEnabled && promos === null,
    });
  } catch (error) {
    return next(error);
  }
};

export const saveOrderDetails = async (req, res, next) => {
  const orderId = toInt(req.params.orderId);

  try {
    const customer = await customerFromForm(req.body);
    const preview = await loadOrderForCheckout(orderId, null);
    if (!preview) throw new PosError("Order not found.");
    if (!ownsOrder(req.user, preview)) throw new PosError("You can only check out your own orders.");
    const previewSubtotal = round2(
      (preview.items || []).reduce((sum, item) => sum + num(item.subtotal), 0)
    );
    const resolvedCustomer = customer === undefined
      ? (preview.customerId ? { customerId: preview.customerId, name: preview.customerName } : null)
      : customer;
    const promo = await quotePromoFromForm(req.body, resolvedCustomer, previewSubtotal);

    await sequelize.transaction(async (t) => {
      const settings = await getSettings();
      const order = await loadOrderForCheckout(orderId, t);
      if (!order) throw new PosError("Order not found.");
      if (!ownsOrder(req.user, order)) throw new PosError("You can only check out your own orders.");
      if (order.status !== "Pending") {
        throw new PosError("Only pending orders can be updated.");
      }

      const orderType = ["Dine-In", "Take-Out"].includes(req.body.orderType)
        ? req.body.orderType
        : order.orderType;
      const tableId = orderType === "Dine-In" ? toInt(req.body.tableId) || null : null;

      let table = null;
      if (tableId) {
        table = await RestaurantTable.findByPk(tableId, {
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
        if (!table) throw new PosError("The selected table no longer exists.");
        const conflict = await Order.findOne({
          where: {
            tableId,
            status: { [Op.in]: ACTIVE_ORDER_STATUSES },
            id: { [Op.ne]: order.id },
          },
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
        if (conflict) {
          throw new PosError(
            `${table.name} is already assigned to order ${conflict.orderNumber}. Choose another table.`
          );
        }
      }

      if (order.tableId && order.tableId !== tableId) {
        await releaseTable(order.tableId, t, order.id);
      }

      let discount = null;
      const discountId = toInt(req.body.discountId) || null;
      if (discountId) {
        discount = await Discount.findOne({
          where: { id: discountId, status: "active" },
          transaction: t,
        });
        if (!discount) throw new PosError("That discount is no longer available.");
      }

      const subtotal = round2(
        order.items.reduce((sum, item) => sum + num(item.subtotal), 0)
      );
      const posDiscount = discountAmountFor(discount, subtotal);
      const totals = computeTotals(
        subtotal,
        posDiscount + Number(promo?.discountAmount || 0),
        settings
      );

      await order.update(
        {
          orderType,
          tableId,
          discountId: discount?.id ?? null,
          ...totals,
          ...customerFields(customer),
          ...promoFields(promo),
        },
        { transaction: t }
      );

      if (table) {
        await table.update({ status: "Occupied" }, { transaction: t });
      }
    });

    flashSuccess(req, "Order details saved.");
    return res.redirect(`/pos/checkout/${orderId}`);
  } catch (error) {
    if (error instanceof PosError) {
      flashError(req, error.message);
      return res.redirect(`/pos/checkout/${orderId}`);
    }
    return next(error);
  }
};

export const processPayment = async (req, res, next) => {
  const orderId = toInt(req.params.orderId);

  try {
    const settings = await getSettings();
    let transactionId;
    let outboxIds = [];
    const customer = await customerFromForm(req.body);
    const preview = await loadOrderForCheckout(orderId, null);
    if (!preview) throw new PosError("Order not found.");
    if (!ownsOrder(req.user, preview)) throw new PosError("You can only pay your own orders.");
    const previewSubtotal = round2(
      (preview.items || []).reduce((sum, item) => sum + num(item.subtotal), 0)
    );
    const resolvedCustomer = customer === undefined
      ? (preview.customerId ? { customerId: preview.customerId, name: preview.customerName } : null)
      : customer;
    const promo = await quotePromoFromForm(req.body, resolvedCustomer, previewSubtotal);

    await sequelize.transaction(async (t) => {
      /* 1. Lock the order and make sure it can be paid exactly once. */
      const order = await loadOrderForCheckout(orderId, t);
      if (!order) throw new PosError("Order not found.");
      if (!ownsOrder(req.user, order)) throw new PosError("You can only pay your own orders.");
      if (order.status === "Cancelled") {
        throw new PosError("This order was cancelled and cannot be paid.");
      }
      if (order.status !== "Pending") {
        throw new PosError("This order has already been processed. Duplicate payment blocked.");
      }
      const existing = await SaleTransaction.findOne({
        where: { orderId: order.id },
        transaction: t,
      });
      if (existing) {
        throw new PosError(
          `Transaction ${existing.transactionNumber} already exists for this order.`
        );
      }
      if (!order.items?.length) throw new PosError("Cannot check out an empty order.");

      /* 2. Re-validate order type and table against live data. */
      const orderType = ["Dine-In", "Take-Out"].includes(req.body.orderType)
        ? req.body.orderType
        : order.orderType;
      const tableId = orderType === "Dine-In" ? toInt(req.body.tableId) || null : null;

      if (tableId) {
        const table = await RestaurantTable.findByPk(tableId, {
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
        if (!table) throw new PosError("The selected table no longer exists.");
        if (table.status === "Occupied" && table.id !== order.tableId) {
          throw new PosError(`${table.name} is currently occupied.`);
        }
        const conflict = await Order.findOne({
          where: {
            tableId,
            status: { [Op.in]: ACTIVE_ORDER_STATUSES },
            id: { [Op.ne]: order.id },
          },
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
        if (conflict) {
          throw new PosError(`${table.name} is already assigned to another order.`);
        }
      }

      /* 3. Re-validate the discount and recompute every amount on the server. */
      const discountId = toInt(req.body.discountId) || null;
      let discount = null;
      if (discountId) {
        discount = await Discount.findOne({
          where: { id: discountId, status: "active" },
          transaction: t,
        });
        if (!discount) throw new PosError("The selected discount is not available.");
      }

      const subtotal = round2(
        order.items.reduce((sum, item) => sum + num(item.subtotal), 0)
      );
      const posDiscountAmount = discountAmountFor(discount, subtotal);
      const totals = computeTotals(subtotal, posDiscountAmount + Number(promo?.discountAmount || 0), settings);

      /* 4. Validate the payment itself. */
      const method = String(req.body.paymentMethod || "");
      if (!PAYMENT_METHODS.includes(method)) {
        throw new PosError("Select a valid payment method.");
      }

      const amountReceived = req.body.amountReceived === "" || req.body.amountReceived == null
        ? null
        : Number(req.body.amountReceived);

      let changeDue = 0;
      let referenceNumber = null;

      if (method === "Cash") {
        if (amountReceived === null || !Number.isFinite(amountReceived)) {
          throw new PosError("Enter the amount received from the customer.");
        }
        if (amountReceived + 0.001 < totals.totalAmount) {
          throw new PosError(
            `Insufficient cash. Amount due is ${currency(totals.totalAmount, settings)}.`
          );
        }
        changeDue = round2(amountReceived - totals.totalAmount);
      } else {
        referenceNumber = String(req.body.referenceNumber || "").trim();
        if (referenceNumber.length < 4) {
          throw new PosError(
            "Enter the GCash reference number."
          );
        }
        if (req.body.verified !== "on") {
          throw new PosError("Confirm you received the GCash payment before saving.");
        }
        if (amountReceived !== null && Number.isFinite(amountReceived)) {
          if (amountReceived + 0.001 < totals.totalAmount) {
            throw new PosError("Amount received is less than the total due.");
          }
        }
      }

      /* 5. Deduct stock once per line, with a row lock and movement record. */
      const requirements = await stockRequirements(order.items, t);
      for (const item of requirements) {
        if (Number(item.quantity) <= 0) {
          throw new PosError("Order quantities must be greater than zero.");
        }
        const inventory = await Inventory.findOne({
          where: { productId: item.productId },
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
        if (!inventory) {
          throw new PosError(`No inventory record exists for "${item.productName}".`);
        }
        const previousStock = Number(inventory.currentStock);
        if (previousStock < Number(item.quantity)) {
          throw new PosError(
            `Not enough stock for "${item.productName}". Only ${previousStock} left; ` +
              `${item.quantity} required. Adjust the order before paying.`
          );
        }
        const newStock = previousStock - Number(item.quantity);
        await inventory.update(
          { currentStock: newStock, lastUpdated: new Date() },
          { transaction: t }
        );
        await InventoryMovement.create(
          {
            productId: item.productId,
            productName: item.productName,
            type: "Sales Deduction",
            quantity: Number(item.quantity),
            previousStock,
            newStock,
            referenceNumber: order.orderNumber,
            reason: `Sale completed for order ${order.orderNumber}.`,
            performedBy: req.user.id,
            performedByName: req.user.name,
          },
          { transaction: t }
        );
      }

      /* 6. Persist the sale, the payment and the applied discount. */
      if (customer !== undefined) await order.update(customerFields(customer), { transaction: t });
      const sale = await SaleTransaction.create(
        {
          transactionNumber: generateNumber("TXN"),
          orderId: order.id,
          orderNumber: order.orderNumber,
          cashierId: req.user.id,
          cashierName: req.user.name,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          serviceCharge: totals.serviceCharge,
          totalAmount: totals.totalAmount,
          paymentStatus: "Paid",
          status: "Completed",
          customerId: order.customerId ?? null,
          customerName: order.customerName ?? null,
          ...promoFields(promo),
        },
        { transaction: t }
      );

      await Payment.create(
        {
          transactionId: sale.id,
          method,
          amount: totals.totalAmount,
          amountReceived: method === "Cash" ? amountReceived : amountReceived ?? totals.totalAmount,
          changeDue,
          referenceNumber,
          status: "Paid",
          paidAt: new Date(),
        },
        { transaction: t }
      );

      if (discount) {
        await TransactionDiscount.create(
          {
            transactionId: sale.id,
            discountId: discount.id,
            name: discount.name,
            type: discount.type,
            value: discount.value,
            amount: posDiscountAmount,
            authorizedBy: req.user.id,
            authorizedByName: req.user.name,
          },
          { transaction: t }
        );
      }

      await order.update(
        {
          orderType,
          tableId,
          discountId: discount?.id ?? null,
          status: "Completed",
          ...totals,
          ...promoFields(promo),
        },
        { transaction: t }
      );

      if (tableId) {
        await RestaurantTable.update(
          { status: "Available" },
          { where: { id: tableId }, transaction: t }
        );
      } else if (order.tableId) {
        await releaseTable(order.tableId, t, order.id);
      }

      transactionId = sale.id;
      // Accounting (and Customer Logs, if a customer was chosen) are told in the same DB transaction.
      outboxIds = await queueIntegration(t, sale, "sale");
    });

    deliverSoon(outboxIds);
    flashSuccess(req, "Payment confirmed. Inventory has been automatically deducted.");
    return res.redirect(`/pos/payment/${transactionId}/confirmation`);
  } catch (error) {
    if (error instanceof PosError) {
      flashError(req, error.message);
      return res.redirect(`/pos/checkout/${orderId}`);
    }
    return next(error);
  }
};

export const paymentConfirmation = async (req, res, next) => {
  try {
    const sale = await SaleTransaction.findByPk(req.params.transactionId, {
      include: [
        { model: Payment, as: "payments" },
        { model: TransactionDiscount, as: "discounts" },
        {
          model: Order,
          as: "order",
          include: [
            { model: RestaurantTable, as: "table" },
            { model: OrderItem, as: "items" },
          ],
        },
      ],
    });

    if (!sale) {
      flashError(req, "Transaction not found.");
      return res.redirect("/pos/transactions");
    }
    if (req.user.role === "cashier" && sale.cashierId !== req.user.id) {
      flashError(req, "You can only view your own transactions.");
      return res.redirect("/pos/transactions");
    }

    return res.render("pos/payment-confirmation", {
      title: "Payment Confirmed",
      active: "terminal",
      transaction: sale.toJSON(),
      posSettings: await getSettings(),
    });
  } catch (error) {
    return next(error);
  }
};

// GET /pos/customers/search?q= : customers from Customer Logs for the checkout picker (read-only).
export const customerSearch = async (req, res, next) => {
  try {
    res.json(await searchCustomers(req.query.q, 20));
  } catch (error) {
    next(error);
  }
};

export const promoQuote = async (req, res, next) => {
  try {
    const quote = await quotePromo({
      code: req.body?.code || req.query.code,
      customerId: req.body?.customerId || req.query.customerId,
      subtotal: req.body?.subtotal || req.query.subtotal,
    });
    res.json({ promo: quote });
  } catch (error) {
    if (error instanceof ErpApiError) {
      return res.status(error.status || 400).json({ error: error.message });
    }
    next(error);
  }
};
