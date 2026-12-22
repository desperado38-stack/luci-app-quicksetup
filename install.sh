#!/bin/sh
# One-line installer for luci-app-quicksetup on OpenWrt 23.05 / 24.10 / 25.12 (opkg & apk)
set -e

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"

echo "==> Installing luci-app-quicksetup files..."
cp -a "$SCRIPT_DIR/root/." /
mkdir -p /www/luci-static/resources/quicksetup /www/luci-static/resources/view/quicksetup
cp -f "$SCRIPT_DIR/htdocs/luci-static/resources/quicksetup/quicksetup.css" /www/luci-static/resources/quicksetup/quicksetup.css
cp -f "$SCRIPT_DIR/htdocs/luci-static/resources/view/quicksetup/index.js" /www/luci-static/resources/view/quicksetup/index.js

chmod 0755 \
	/etc/init.d/quicksetup-init \
	/usr/libexec/quicksetup-portal \
	/usr/libexec/rpcd/quicksetup \
	/www/cgi-bin/portal

# If the router already has a root password set, mark completed=1 so we don't hijack DNS with the first-boot captive portal
SHADOW_HASH="$(awk -F: '$1=="root"{print $2}' /etc/shadow 2>/dev/null)"
if [ -n "$SHADOW_HASH" ] && [ "$SHADOW_HASH" != "!" ] && [ "$SHADOW_HASH" != "*" ]; then
	uci -q set quicksetup.main.completed='1'
	uci -q set quicksetup.main.wifi_inited='1'
	uci -q commit quicksetup
	echo "    [INFO] Existing root password detected -> marked completed=1 (captive portal disabled)."
fi

/etc/init.d/quicksetup-init enable 2>/dev/null || true
/etc/init.d/rpcd restart

# Bust LuCI menu & resource cache (both opkg and apk systems)
[ -f /usr/lib/opkg/status ] && touch /usr/lib/opkg/status
[ -f /lib/apk/db/installed ] && touch /lib/apk/db/installed
rm -f /tmp/luci-indexcache.*

echo ""
echo "==> Done! Log out and log back into LuCI, then open: Quick Setup (快速設定)"
