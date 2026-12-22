include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-quicksetup
PKG_VERSION:=1.0.0
PKG_RELEASE:=1
PKG_LICENSE:=Apache-2.0
PKG_MAINTAINER:=desperado38-stack

LUCI_TITLE:=First-Boot Quick Setup Wizard for OpenWrt (Router / AP / Repeater + Captive Portal)
LUCI_DEPENDS:=+luci-base +ucode +ucode-mod-fs +ucode-mod-uci +ucode-mod-ubus
LUCI_PKGARCH:=all

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
