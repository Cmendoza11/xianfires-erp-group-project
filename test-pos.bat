@echo off
title DJ's ERP - connection test (POS ^& Inventory)
echo Testing the connection to the DJ's ERP host 192.168.1.221 ...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "$h='192.168.1.221'; $ok=$true; foreach ($t in @(@{p=3306;n='Database (MySQL)'}, @{p=3000;n='Accounting'})) { $r = Test-NetConnection $h -Port $t.p -WarningAction SilentlyContinue; if ($r.TcpTestSucceeded) { Write-Host ('  OK    ' + $t.n + ' reachable on port ' + $t.p) -ForegroundColor Green } else { $ok=$false; Write-Host ('  FAIL  ' + $t.n + ' NOT reachable on port ' + $t.p) -ForegroundColor Red } }; try { $b = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 ('http://' + $h + ':3000/api/v1/health')).Content; if ($b -match 'ok') { Write-Host '  OK    Accounting API answers' -ForegroundColor Green } else { $ok=$false; Write-Host '  FAIL  Accounting API gave an unexpected answer' -ForegroundColor Red } } catch { $ok=$false; Write-Host '  FAIL  Accounting API not answering' -ForegroundColor Red }; Write-Host ''; if ($ok) { Write-Host 'All good. Put the settings from connect-pos.txt in your .env and start your system.' -ForegroundColor Cyan } else { Write-Host 'Fix: be on the SAME Wi-Fi or hotspot as the host, and ask the host to run DJs-ERP-Host.bat. School Wi-Fi blocking? Everyone joins one phone hotspot.' -ForegroundColor Yellow }"
echo.
pause
