#!/usr/bin/env bash
# Builder-only experiment for #94. Run as an unprivileged user in a fresh,
# offline Alpine sandbox, never on a publisher host or in the download verifier.
set -euo pipefail
umask 077
export LC_ALL=C

if [[ $# != 2 || ! $1 =~ ^[0-9a-f]{64}$ || ! $2 =~ ^[0-9a-f]{64}$ ]]; then
  echo 'Expected SQUASHFS_SHA256 APPLICATION_SHA256 in an isolated review directory' >&2
  exit 2
fi
[[ $EUID != 0 && $(uname -m) == x86_64 && -f /etc/alpine-release ]]
[[ $(ls /sys/class/net) == lo ]] || { echo 'Disconnect the builder before review' >&2; exit 1; }
top=$PWD
[[ $top =~ ^/[a-zA-Z0-9_/-]+$ ]]
application=$2
# Verify all external source bytes before unpacking or building anything.
sha256sum -c <<SUMS
$1  payload
70589cfd5e1cff7ccd6ac91c86c01be340b227285c5e200baa284e401eea2ca0  inputs/fuse.tar.xz
e27ea3c837e9c660e1a9a2993b673ae93bbb53077330efba8654031e302d4e8e  inputs/runtime.tar.gz
db0238c5981dabbd80ee09ae15387f390091668ca060a7bc38047912491443d3  inputs/squash.tar.gz
SUMS
mkdir review
cd review
mkdir -p include/{fuse3,squashfuse} lib/pkgconfig
prefix=$PWD
for archive in fuse.tar.xz runtime.tar.gz squash.tar.gz; do
  tar xf "$top/inputs/$archive"
done
runtime=$prefix/type2-runtime-fedfad51acc2860b2916a1eef32ba4a500ff31ef
fuse=$prefix/fuse-3.15.0
map="-ffile-prefix-map=$prefix=."
(
  cd "$fuse"
  patch --fuzz=0 -p1 < "$runtime/patches/libfuse/mount.c.diff"
  echo '00deae39a39491642110fcbee871023054ed8d66f25825f8c18810d5e4cdb736  lib/mount.c' | sha256sum -c -
  CFLAGS="$map" meson setup --prefix=/usr build
  meson configure build --default-library static
  ninja -C build -j4 lib/libfuse3.a
  cp include/*.h build/libfuse_config.h "$prefix/include/fuse3/"
  cp build/lib/libfuse3.a "$prefix/lib/"
  sed "s|^prefix=/usr$|prefix=$prefix|" build/meson-private/fuse3.pc > "$prefix/lib/pkgconfig/fuse3.pc"
)
(
  cd squashfuse-0.5.2
  export PKG_CONFIG_PATH="$prefix/lib/pkgconfig"
  export CFLAGS="-ffunction-sections -fdata-sections -Os $map"
  ./autogen.sh
  ./configure LDFLAGS=-static
  make -j4
  cp ./*.h "$prefix/include/squashfuse/"
  cp .libs/libsquashfuse{,_ll}.a "$prefix/lib/"
)
# Keep one runtime object and both SquashFS archives fixed across links.
cd "$runtime/src/runtime"
clang -I"$prefix/include" -I"$prefix/include/squashfuse" -I"$prefix/include/fuse3" \
  -std=gnu99 -Os -D_FILE_OFFSET_BITS=64 '-DGIT_COMMIT="https://github.com/AppImage/type2-runtime/commit/fedfad5"' \
  -ffunction-sections -fdata-sections -Wall -Werror -fPIE -c runtime.c -o "$prefix/lib/runtime.o"

link_and_extract() (
  out=$prefix/$1
  mkdir "$out"
  clang -static -static-pie -T data_sections.ld -Wl,--gc-sections,-Map="$out/runtime.map" \
    "$prefix/lib/runtime.o" -L"$prefix/lib" -lsquashfuse -lsquashfuse_ll -lzstd -lz -lfuse3 -lmimalloc \
    -o "$out/runtime"
  cd "$out"
  # Hash actual loaded files, not just library names from the command line.
  awk '$1=="LOAD" {print $2}' runtime.map > paths
  grep -Fx "$prefix/lib/libfuse3.a" paths
  grep -Fx "$prefix/lib/runtime.o" paths
  while read -r input; do sha256sum "$input"; done < paths > inputs.sha256
  grep -vF "  $prefix/lib/libfuse3.a" inputs.sha256 > fixed.sha256
  objcopy --only-keep-debug runtime runtime-x86_64.debug
  strip --strip-debug --strip-unneeded runtime
  objcopy --add-gnu-debuglink runtime-x86_64.debug runtime
  printf 'AI\002' | dd of=runtime bs=1 seek=8 conv=notrunc
  cat runtime "$top/payload" > local.AppImage
  chmod 700 local.AppImage
  offset=$(./local.AppImage --appimage-offset)
  [[ $offset == "$(stat -c %s runtime)" ]]
  tail -c "+$((offset + 1))" local.AppImage | cmp - "$top/payload"
  # Never launch the application. Exercise only this locally linked reader.
  ./local.AppImage --appimage-extract usr/bin/git-khronos
  printf '%s  squashfs-root/usr/bin/git-khronos\n' "$application" | sha256sum -c -
  sha256sum runtime local.AppImage > outputs.sha256
)

link_and_extract control
# Add an inert, retained data marker to one already-linked translation unit.
marker=GK-libfuse-relink-proof-1
printf '\n__attribute__((used,retain)) const char gk_relink_check[] = "%s";\n' "$marker" >> "$fuse/lib/mount.c"
ninja -C "$fuse/build" -j4 lib/libfuse3.a
mv "$prefix/lib/libfuse3.a" "$prefix/control/"
cp "$fuse/build/lib/libfuse3.a" "$prefix/lib/"
link_and_extract modified
cd "$prefix"
cmp control/fixed.sha256 modified/fixed.sha256
if cmp -s control/libfuse3.a lib/libfuse3.a || grep -aFq "$marker" control/runtime; then
  echo 'Unexpected relink control' >&2
  exit 1
fi
grep -aFq "$marker" modified/runtime
echo 'Both local runtimes extracted the expected application; only the libfuse archive changed.'
