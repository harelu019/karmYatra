import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const version = String(pkg.version).trim();
const description = String(
  pkg.description || "Offline-first personal workspace for planning, focus, habits, goals, and reflection.",
).trim();

function parseFlag(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
}

const checkMode = process.argv.includes("--check");
const outDir = parseFlag("--out-dir") || "packaging/arch";
const sha256 = (parseFlag("--sha256") || "SKIP").trim();
const appimageName = (parseFlag("--appimage-name") || `karmyatra._\${pkgver}_amd64.AppImage`).trim();

const pkgbuild = `# Maintainer: harelu019 <https://github.com/harelu019/karmYatra>
pkgname=karmyatra-bin
pkgver=${version}
pkgrel=1
pkgdesc="${description.replace(/"/g, '\\"')}"
arch=('x86_64')
url="https://github.com/harelu019/karmYatra"
license=('LicenseRef-AllRightsReserved')
depends=('gtk3' 'webkit2gtk-4.1' 'libayatana-appindicator' 'alsa-lib' 'hicolor-icon-theme')
provides=('karmyatra')
conflicts=('karmyatra')
options=('!strip')
_appimage="${appimageName}"
source_x86_64=("\${_appimage}::https://github.com/harelu019/karmYatra/releases/download/v\${pkgver}/\${_appimage}")
noextract=("\${_appimage}")
sha256sums_x86_64=('${sha256}')

prepare() {
  cd "\${srcdir}"
  chmod +x "\${_appimage}"
  rm -rf squashfs-root
  ./"\${_appimage}" --appimage-extract >/dev/null
}

package() {
  cd "\${srcdir}/squashfs-root"

  install -dm755 "\${pkgdir}/opt/karmyatra" "\${pkgdir}/usr/bin"
  cp -a . "\${pkgdir}/opt/karmyatra/"
  ln -s /opt/karmyatra/AppRun "\${pkgdir}/usr/bin/karmyatra"

  install -dm755 "\${pkgdir}/usr/share/applications"
  cat > "\${pkgdir}/usr/share/applications/karmyatra.desktop" <<'EOF'
[Desktop Entry]
Name=karmyatra.
Comment=${description}
Exec=/usr/bin/karmyatra %U
Terminal=false
Type=Application
Icon=karmyatra
Categories=Office;Utility;
StartupWMClass=app.karmyatra.desktop
EOF

  local icon_src=""
  for candidate in ".DirIcon" "usr/share/icons/hicolor/512x512/apps/"*.png "usr/share/icons/hicolor/256x256/apps/"*.png; do
    if [ -f "\${candidate}" ]; then
      icon_src="\${candidate}"
      break
    fi
  done
  if [ -n "\${icon_src}" ]; then
    install -Dm644 "\${icon_src}" "\${pkgdir}/usr/share/icons/hicolor/512x512/apps/karmyatra.png"
  fi
}
`;

const resolvedAppimage = appimageName.replaceAll("${pkgver}", version);
const srcinfo = `pkgbase = karmyatra-bin
\tpkgdesc = ${description}
\tpkgver = ${version}
\tpkgrel = 1
\turl = https://github.com/harelu019/karmYatra
\tarch = x86_64
\tlicense = LicenseRef-AllRightsReserved
\tdepends = gtk3
\tdepends = webkit2gtk-4.1
\tdepends = libayatana-appindicator
\tdepends = alsa-lib
\tdepends = hicolor-icon-theme
\tprovides = karmyatra
\tconflicts = karmyatra
\tnoextract = ${resolvedAppimage}
\toptions = !strip
\tsource_x86_64 = ${resolvedAppimage}::https://github.com/harelu019/karmYatra/releases/download/v${version}/${resolvedAppimage}
\tsha256sums_x86_64 = ${sha256}

pkgname = karmyatra-bin
`;

const pkgbuildPath = join(outDir, "PKGBUILD");
const srcinfoPath = join(outDir, ".SRCINFO");

function normalizeEol(value) {
  return String(value).replace(/\r\n?/g, "\n");
}

if (checkMode) {
  const existingPkgbuild = normalizeEol(readFileSync(pkgbuildPath, "utf8"));
  const existingSrcinfo = normalizeEol(readFileSync(srcinfoPath, "utf8"));
  const mismatches = [];
  if (existingPkgbuild !== normalizeEol(pkgbuild)) mismatches.push("PKGBUILD");
  if (existingSrcinfo !== normalizeEol(srcinfo)) mismatches.push(".SRCINFO");
  if (mismatches.length > 0) {
    console.error(
      `Arch packaging files in ${outDir}/ (${mismatches.join(", ")}) are out of sync with package.json v${version}. Run: node scripts/arch-pkgbuild.mjs`,
    );
    process.exit(1);
  }
  console.log(`Verified Arch PKGBUILD and .SRCINFO match v${version}.`);
} else {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(pkgbuildPath, pkgbuild, "utf8");
  writeFileSync(srcinfoPath, srcinfo, "utf8");
  console.log(`Generated ${pkgbuildPath} and ${srcinfoPath} for v${version}.`);
}
