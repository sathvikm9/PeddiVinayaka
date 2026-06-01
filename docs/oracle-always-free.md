# Oracle Cloud Always Free Deployment

This app is a long-running Node.js watcher. On Oracle Cloud Always Free, run it on an Ubuntu VM with `systemd`.

## 1. Create the VM

- Create an **Oracle Cloud Always Free** Ubuntu instance.
- Open inbound SSH access in the VM security rules.
- SSH into the VM.

## 2. Install system packages

Run:

```bash
sudo bash scripts/oracle/install-ubuntu.sh
```

This installs:
- Node.js 20
- Chromium
- Git

## 3. Copy the project

Clone your repo on the VM:

```bash
git clone <your-repo-url> ticket-watcher
cd ticket-watcher
npm ci
npm run build
```

## 4. Configure environment

Create `.env`:

```bash
cp .env.example .env
```

Set these values:

- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_SECURE`
- `SMTP_USER`
- `SMTP_PASS`
- `EMAIL_FROM`
- `EMAIL_TO`
- `PLAYWRIGHT_EXECUTABLE_PATH`

For Ubuntu with Chromium from apt, this is usually:

```bash
PLAYWRIGHT_EXECUTABLE_PATH=/usr/bin/chromium-browser
```

If that path does not exist, check:

```bash
which chromium-browser
which chromium
```

## 5. Keep only the March 14 show

Make sure [watchlist.json](/Users/sathvikmarpuri/Documents/Playground%202/watchlist.json) contains only the one show you want.

## 6. Install the service

Copy the service template:

```bash
sudo cp scripts/oracle/ticket-watcher.service /etc/systemd/system/ticket-watcher.service
```

Edit these two lines inside the service file:

- `WorkingDirectory=/home/ubuntu/ticket-watcher`
- `ExecStart=/usr/bin/node /home/ubuntu/ticket-watcher/dist/index.js`

Then run:

```bash
sudo systemctl daemon-reload
sudo systemctl enable ticket-watcher
sudo systemctl start ticket-watcher
```

## 7. Verify

Check status:

```bash
sudo systemctl status ticket-watcher
```

View logs:

```bash
journalctl -u ticket-watcher -f
```

## 8. Update later

When you change code:

```bash
cd ~/ticket-watcher
git pull
npm ci
npm run build
sudo systemctl restart ticket-watcher
```
