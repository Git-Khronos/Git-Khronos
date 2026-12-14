# Independent Debian candidate review (#8)

**Decision requested:** identify any remaining notice or source-access gaps
for one exact candidate. The reviewer should be independent of the person
who prepared the evidence. A successful CI run is not approval. No private
key, installation or execution of the package is needed.

## Handoff

The maintainer runs `task release:download -- TAG RUN-ID` after a successful
qualification. Provide a copy of the archive, both CycloneDX inventories,
`SHA256SUMS` and `candidate.json` in `candidate/`, plus
`candidate-notices/debian-notice-coverage.json`. Include the link to the
specific workflow attempt. Retain the full download privately. Do not send
a signing directory, linker inputs, private paths or raw application logs.

From the verified directory, using the matching source checkout for the
tools, set `repo` to its absolute path and run:

```bash
set -euo pipefail
tag=$(jq -er '.tag' candidate/candidate.json)
deb="candidate/Git-Khronos_${tag#v}_amd64.deb"
coverage=candidate-notices/debian-notice-coverage.json
jq '{repository, tag, commit, runId, attempt}' candidate/candidate.json
node "$repo/tools/check-debian-candidate-run.mjs" --inventories candidate "$coverage" "$tag"
sha256sum "$deb" "$coverage"
```

Record the tag, source commit, run ID, attempt and hashes. Match these
to the qualification, not just the version printed on the package.
Compare both CycloneDX inventories with the extracted notice records.
A replacement archive or new attempt needs a new review.

The inventory check also compares the report with
`gk:debian:notice-coverage-sha256` on the packaged executable's CycloneDX
entry. The builder hashes compact JSON with recursively sorted object keys
and unchanged array order. It excludes only the top-level
`artifactInventorySha256`, which is checked against the finished inventory
separately. This catches changes to findings even when the three file
hashes still match. It does not authenticate the workflow or prove the
findings correct. Older candidates without this property need a fresh
qualification; do not edit the downloaded inventory to add it.
Keep the report and both inventories with the download. `task sign` repeats
this check before prompting, and `task release:submit` repeats it even
when resuming with an existing signature. The signature covers the Debian
archive, not the separate report or inventories.

## Rust review worksheet

Run in the same shell. The columns are evidence group, exact crate,
declared license, source location and number of notice records. This
reads the package without installing it. A missing group on an older
report is not an empty group.

```bash
dpkg-deb --fsys-tarfile "$deb" |
  tar -xOf - ./usr/share/doc/git-khronos/rust-dependency-notices.json.gz |
  gzip -dc |
  jq -r --slurpfile report "$coverage" '
    $report[0].link as $link |
    ([$link.positiveRegistryOrigins[] | [., "text-range"]] +
     [$link.registryInputsWithoutRange[] | [., "archive-no-range"]] +
     [$link.registryNoticesWithoutArchive[] | [., "catalog-no-archive"]]) as $rows |
    ($rows | map({key: .[0], value: .[1]}) | from_entries) as $groups |
    if ($groups | keys) != ([.packages[] | .name + "@" + .version] | sort)
        or ($groups | length) != ($rows | length)
    then error("Catalog and evidence groups disagree")
    else .packages[] | (.name + "@" + .version) as $id |
      [$groups[$id], $id, .license, .source, (.notices | length)] | @tsv
    end'
```

- **text-range:** a positive linker range; compare these identities to
  the artifact inventory's Cargo components.
- **archive-no-range:** Cargo emitted an rlib but the map did not assign
  it a separate range. Check possible inlining and embedded origins.
- **catalog-no-archive:** the conservative catalog names the dependency
  but the report did not observe a corresponding rlib. Review build-time
  use and generated code separately.

Neither of the last two groups proves inclusion or exclusion. Do not add
them wholesale to the artifact inventory.

## Questions to resolve

1. Do the versioned source locations, upstream notices and checksums
   correspond to the actual inputs? Check supplemental records and
   project-authored source notices, including selectors. Review the
   embedded btoi port separately from its gix-utils parent and distinguish
   the local Git hex adapter from the registry package of the same name.
2. Are the Rust toolchain, Jammy startup objects and remaining unattributed
   ranges accounted for? Compare source archives and notices with the
   pinned distribution records. Record any unknown origins explicitly.
3. Do the emitted frontend dependencies, embedded helpers, assets and
   supplemental texts match the renderer inputs? Check the dialog plugin
   and vendored helpers even when the parent package is already listed.
4. Can a recipient actually obtain the relevant source versions, local
   modifications and build instructions? Record retrieval evidence and
   any additional delivery or attribution work the reviewer identifies.

See [Linux evidence checks](linux-acceptance.md#prerequisites) and
[third-party provenance](provenance/third-party-code.md) for the inputs.
Return a dated review with the reviewer, exact candidate identity above,
evidence consulted, unresolved items, owners and disposition. A missing
source, uncertain attribution or unresolved obligation stays open for
independent follow-up. This record does not sign or publish anything.

### Review outcome: v0.2.1, 2026-12-14

Do not publish the [attempt 1 candidate](https://github.com/Git-Khronos/Git-Khronos/actions/runs/49270697975/attempts/1)
from `510d2f13a27297497c9032ac1c0c52f584e8dadf`.
Debian SHA-256: `bbcb0ff1af4ee18a9f8065bcaba1f7d1b50e3b3f8716e1edc1d6c70d1b21d960`.
Coverage SHA-256: `ee8e4cb568cec5963e58965bc8b1abeb6053a029b06c0822e675d8ee3298d5f3`.

Codex technical review with separate source, renderer and link-origin
reviewers (automated, not legal approval):

- All 1,533 tracked source entries matched a public commit download. The
  six MPL archives, selectors, btoi and local hex adapter checks passed.
  All 826 existing registry notice bodies matched their recorded hashes.
  The release maintainer should link exact source and build instructions
  alongside the replacement download.
- The 24 npm identities and notices checked out. The embedded helper's
  Microsoft notice was present under tslib; clarify the mapping.
- **Failed:** the catalog omitted [module notices](provenance/third-party-code.md#rust-module-level-notices-debian-review-2026-12-14),
  including W3C terms in tao. The packaging fix applies only to new builds.
  In a replacement catalog, compare each `headerLines` record with that
  many newline-terminated lines from the one-based `startLine` of the
  locked crate member; compare
  full-file records as before.
- The Rust distribution records and Jammy startup object pins matched.
  The build owner still needs evidence for the 115 unattributed text ranges
  (321,660 bytes, excluding gaps). The release maintainer must assess
  startup notice and source delivery. Do not treat archive matches as
  proof of all embedded origins.

The five successful OS lifecycle checks cover the rejected bytes only.
Preserve the tag and repeat qualification and review for a new candidate.

### Follow-up: local Ubuntu line-table diagnostic, 2026-12-14

This is **not** the tag or a replacement qualification. An isolated Ubuntu
22.04 build of `e0c957cc4b4c5311c6288ceb61a6f311f8457110` added only the
final target's line-table and LLD reproduction flags. The unsigned package
SHA-256 was `407a84816a283af07f886859d2fe15bac289389776f8e7450bb83f719f4967ca`.
It passed the builder checks for 835 Rust notice records, both startup
notices and 24 frontend identities. Rechecking that same package with the
new line-table verifier produced coverage SHA-256
`2213c50f2a8712d1d723b89b94db28590b6552b4e279ac5183f0ac0dbe428f53`.

The exact LLD replay matched the pre-bundle executable. The second replay
retained debug information and matched all 22,996,454 text bytes, including
addresses. Two versions of addr2line agreed after excluding file-only
guesses. Of 321,667 bytes in 115 ranges without a package assignment:

| Rust lines observed at a byte address | Bytes |
| --- | ---: |
| One | 96,432 |
| Multiple frames | 213,440 |
| No positive line number | 11,795 |

The 108 paths with positive line numbers resolved to one workspace file,
92 Rust library files, eight compiler-remapped hashbrown files and seven
files from glob, serde_json, tauri, tauri-utils and url. The observed line
numbers were within the corresponding source files. The Rust distribution
also pins hashbrown 0.17.1. Do not assign compiler-remapped frames to a
separate application dependency on the strength of the matching version.

Four ranges (410 bytes) lacked line numbers throughout. The map labels
them as three allocator shims and main; that does not prove authorship.
The other 11,385 bytes without lines occur within partially covered
ranges. Keep all 115 ranges visible in the original accounting. This
supplements the conservative notice catalog; it is not legal clearance.
Rerun the diagnostics on the exact next candidate. Older artifacts without
line tables cannot be assigned the new observations.
