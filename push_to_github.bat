@echo off
REM Push TradeOracle code to GitHub

echo.
echo [*] Configuring Git...
git config --global user.name "mitsu-hm"
git config --global user.email "your-email@example.com"

echo.
echo [*] Checking git status...
git status

echo.
echo [*] Adding all files...
git add .

echo.
echo [*] Committing changes...
git commit -m "feat: Rename project to TradeOracle and update branding

- Updated app.py docstring and startup message
- Updated HTML title, meta tags, and brand display
- Updated JavaScript header comments
- Updated Docker image tags in documentation
- All API endpoints preserved for backward compatibility"

echo.
echo [*] Pushing to GitHub...
git push origin main

echo.
echo [+] Push complete!
echo.
pause
