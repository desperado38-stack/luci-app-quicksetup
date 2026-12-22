#!/bin/sh
# Uninstaller for luci-app-quicksetup
set -e

echo "==> Removing luci-app-quicksetup..."
[ -x /usr/libexec/quicksetup-portal ] && /usr/libexec/quicksetup-portal disable 2>/dev/null || true
/etc/init.d/quicksetup-init disable 2>/dev/null || true

rm -rf \
	/etc/config/quicksetup \
	/etc/init.d/quicksetup-init \
	/usr/libexec/quicksetup-portal \
	/usr/libexec/rpcd/quicksetup \
	/usr/share/luci/menu.d/00-luci-app-quicksetup.json \
	/usr/share/quicksetup \
	/usr/share/rpcd/acl.d/luci-app-quicksetup.json \
	/www/cgi-bin/portal \
	/www/luci-static/resources/quicksetup \
	/www/luci-static/resources/view/quicksetup/index.js

/etc/init.d/rpcd restart 2>/dev/null || true
[ -f /usr/lib/opkg/status ] && touch /usr/lib/opkg/status
[ -f /lib/apk/db/installed ] && touch /lib/apk/db/installed
rm -f /tmp/luci-indexcache.*

echo "==> Uninstalled cleanly."
