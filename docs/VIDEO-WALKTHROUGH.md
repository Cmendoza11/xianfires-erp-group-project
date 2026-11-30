# Video walkthrough: DJ's ERP Accounting

A screen-recording guide for the live site, **https://clean-coral-coyote-24.hostingersite.com/admin**.
Each step says what to click, then what to say. The **core path** (steps 1 to 8) runs about 3 minutes;
the optional steps make it about 5.

## Before you record

- [ ] Open the site 1 minute early: after it has been idle, the first load takes about 20 seconds.
- [ ] In hPanel, redeploy the latest `feature/accounting-pwa` and purge the CDN cache. Check that the
      sidebar shows **Signed in as ADMINISTRATOR** under "DJ's ERP · Accounting".
- [ ] Create the two extra test users if they are not there yet (step 7 shows how):
      an **Accountant** and a **Viewer**. Write their passwords down for yourself, not on screen.
- [ ] Browser zoom 100%, other tabs closed, notifications off, dark theme.
- [ ] Keep `Ctrl+F5` ready in case a page shows an old version.

## 1. Introduction (15 s) — Dashboard

Log in as the Administrator. The dashboard opens.

> "Magandang araw po. Ako po si CJ Mendoza. Ito po ang Accounting module ng DJ's ERP, ang ERP ng DJ's
> FoodHub. Online na po ito sa Hostinger. Nakikita po rito ang Cash, Revenue, Expenses at Net income,
> at ang graph ng kita at gastos bawat buwan."

Point at **Receivables** (with overdue invoices) and **Payables** on the right.

## 2. Role shown on screen (10 s)

Point at **Signed in as ADMINISTRATOR** in the sidebar and **· Administrator** on the dashboard.

> "Laging nakikita po kung anong role ang naka-login. Tatlo po ang role: Administrator, Accountant
> at Viewer."

## 3. Double-entry: out of balance (35 s) — Journal Entries → New

1. Line 1: **6100 Rent Expense**, Debit `5000`.
2. Line 2: **1010 Cash in Bank**, Credit `4000`. The red **Out of balance by 1,000.00** appears.

> "Double-entry po ang system: dapat pantay ang debit at credit. Kapag hindi, ayaw nitong i-post."

3. Change the credit to `5000`. The message disappears. Type a description, click **Post entry**.

> "Pantay na po, kaya na-post. Ang naka-post na entry ay hindi binubura; Reverse ang ginagamit para
> may audit trail."

4. Optional: open the posted entry and click **Reverse entry** to show the reversal.

## 4. Sales and purchases (25 s)

- **Sales Invoices**: open **Mindoro Events & Weddings** or **Puerto Galera Beach Resort** (overdue).

> "Kapag nag-invoice po, automatic na Accounts Receivable at Sales, kasama ang 12% VAT. Kapag
> binayaran, Cash na."

- **Bills**: open one from **Calapan Meat & Poultry Supply**.

> "Ganoon din po sa bills mula sa supplier: Accounts Payable at gastos."

## 5. Delete vs. Deactivate (25 s) — Chart of Accounts

Scroll the list. Point at **Delete** on an unused account and **Deactivate** on an account with entries
(for example **6100 Rent Expense**). Click **Deactivate** to show the dialog, then **Cancel**.

> "Ang account na wala pang transaksyon ay puwedeng i-Delete at napupunta sa Recycle Bin. Pero ang may
> journal entries na ay hindi puwedeng burahin, para hindi masira ang libro. Deactivate po ang gamit:
> hindi na magagamit sa bagong entry, pero nananatili sa reports. Ganoon din po sa customers at suppliers."

## 6. Reports (30 s)

1. **Trial Balance**: point at the totals and **Balanced — total debits equal total credits**.
2. **Income Statement**: revenue, expenses, net income.
3. **Balance Sheet**: Assets = Liabilities + Equity. Click **Print**.

> "Pantay po ang debit at credit sa Trial Balance, kaya balanced ang libro. Printable at may Export to
> Excel ang mga report."

## 7. Role-based access (40 s)

1. **Users** (Admin menu): scroll to **Roles and permissions**.

> "Ito po ang permissions ng bawat role. Server ang nagbabawal, hindi lang ang button."

2. If needed, click **New user**, pick the **Viewer** role, save. (Do not show the password.)
3. Log out. Log in as the **Viewer**. Point at **Signed in as VIEWER** and the blue read-only notice.
   Open **Sales Invoices**: there is no **New invoice** button.
4. Type `/admin/users` after the site address and press Enter: **Access denied**.

> "Ang Viewer po ay read-only: nakikita ang lahat ng records at reports pero hindi makakapagbago. Kahit
> i-type ang address ng Users page, hinaharang ng server."

5. Optional: log in as the **Accountant**. Point at **Signed in as ACCOUNTANT**: bookkeeping buttons are
   there, but Users, Settings, Period Closing, Backups and Audit Log are not.

## 8. Closing (10 s)

Log back in as Administrator, open **Audit Log**.

> "Naka-record po sa Audit Log ang bawat galaw: sino, ano at kailan. May Android app at installable
> web app na rin po ito para sa cellphone. Maraming salamat po."

## Optional extras (if there is time)

| Page | What to show | What to say |
|---|---|---|
| Expense Vouchers → New | Attach a receipt image | "Larawan o PDF lang, 2 MB pababa, at sinusuri ang laman ng file." |
| Fixed Assets | The two kitchen assets | "Straight-line depreciation, buwan-buwan na naka-post." |
| Budget vs Actual | This month's budget | "Pinaghahambing ang budget at aktwal na gastos." |
| Period Closing | Lock a month | "Kapag naka-lock ang buwan, wala nang makakapag-post sa petsang iyon." |
| Login page | 3 wrong passwords | "May lockout: 3 maling subok, 1 minutong hintay." |

## If something goes wrong while recording

| What you see | Do this |
|---|---|
| "You are offline" | The server is waking up or stopped: wait 20 seconds, then click **Try again**. |
| No "Signed in as …" in the sidebar | The new version is not deployed yet: redeploy in hPanel, purge the CDN, `Ctrl+F5`. |
| "Out of balance" | Expected: debits and credits are not equal yet. |
| "… cannot be deleted. Set it to inactive instead." | Expected for records with transactions: use **Deactivate**. |
| Access denied | Expected for a role without access. Log in as the Administrator. |
