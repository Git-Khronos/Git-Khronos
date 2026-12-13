# Git Khronos prioritized backlog

Audited `dev` at [`9408d04f`](https://github.com/Git-Khronos/Git-Khronos/commit/9408d04f69b6a0e2bb35598da32cad5000993d73). This is a ranked backlog, not a release schedule or a claim that every investigated problem is a bug.

**Publication:** 100 open issues verified against five GitHub milestones. Implementation is paused for review.

## Ranking

Daily-driver quality first. P0 contains explicit release and rollout gates. Other items use P1 (26+), P2 (19–25), and P3 (below 19). Score = 3 × user impact + 2 × workflow frequency/reach (each 0–5) + evidence strength (0–3) + dependency unblock value (0–3). Ties favor lower estimated effort, then title. Scores are prioritization judgments, not measured prevalence. Evidence may establish a documented gap without proving a bug. Dependencies take precedence over rank.

Priority totals: P0: 4, P1: 10, P2: 65, P3: 21.

The WSLg first-status experiment stays off by default unless **both** sizes pass the original qualification. Private Xvfb supports investigation, not WSLg qualification. DOM and frame callbacks are not physical presentation.

## Milestones

- **S:** [Git Safety & Recovery](https://github.com/Git-Khronos/Git-Khronos/milestone/1) (21)
- **P:** [Performance & Responsiveness](https://github.com/Git-Khronos/Git-Khronos/milestone/2) (11)
- **D:** [Daily Workflows & Accessibility](https://github.com/Git-Khronos/Git-Khronos/milestone/3) (33)
- **R:** [Release Readiness & Developer Experience](https://github.com/Git-Khronos/Git-Khronos/milestone/4) (12)
- **X:** [Platform & Hosted Expansion](https://github.com/Git-Khronos/Git-Khronos/milestone/5) (23)

## Ranked index

| Rank | Priority | ID | Work item | Milestone | GitHub |
| ---: | :--- | :--- | :--- | :---: | :--- |
| 1 | P0 | GK-B001 | [Investigate the 100k-commit WSLg changed-file restore tail](#gk-b001) | P | [#3](https://github.com/Git-Khronos/Git-Khronos/issues/3) |
| 2 | P0 | GK-B002 | [Qualify signed upgrade recovery during unpack and configuration](#gk-b002) | R | [#7](https://github.com/Git-Khronos/Git-Khronos/issues/7) |
| 3 | P0 | GK-B003 | [Qualify the exact publisher Debian archive across supported distributions](#gk-b003) | R | [#9](https://github.com/Git-Khronos/Git-Khronos/issues/9) |
| 4 | P0 | GK-B004 | [Verify the release payload's dependency notices and source availability](#gk-b004) | R | [#8](https://github.com/Git-Khronos/Git-Khronos/issues/8) |
| 5 | P1 | GK-B005 | [Attribute the WSLg WebKit frame-delivery gap during cold restore](#gk-b005) | P | [#4](https://github.com/Git-Khronos/Git-Khronos/issues/4) |
| 6 | P1 | GK-B006 | [Add recovery-backed nested hunk discard on Linux](#gk-b006) | S | [#10](https://github.com/Git-Khronos/Git-Khronos/issues/10) |
| 7 | P1 | GK-B007 | [Attribute and reduce uncached workspace switch time to destination graph](#gk-b007) | P | [#11](https://github.com/Git-Khronos/Git-Khronos/issues/11) |
| 8 | P1 | GK-B008 | [Measure and improve visible feedback during cold workspace restore](#gk-b008) | P | [#5](https://github.com/Git-Khronos/Git-Khronos/issues/5) |
| 9 | P1 | GK-B009 | [Measure first visual feedback for warm graph and file interactions](#gk-b009) | P | [#6](https://github.com/Git-Khronos/Git-Khronos/issues/6) |
| 10 | P1 | GK-B010 | [Qualify screen-reader operation on an installed Linux desktop](#gk-b010) | D | [#12](https://github.com/Git-Khronos/Git-Khronos/issues/12) |
| 11 | P1 | GK-B011 | [Expose a searchable keyboard shortcut reference](#gk-b011) | D | [#13](https://github.com/Git-Khronos/Git-Khronos/issues/13) |
| 12 | P1 | GK-B012 | [Complete the Merge Tool journey with keyboard and focus restoration](#gk-b012) | D | [#14](https://github.com/Git-Khronos/Git-Khronos/issues/14) |
| 13 | P1 | GK-B013 | [Qualify a private HTTPS remote with installed credential helpers](#gk-b013) | R | [#15](https://github.com/Git-Khronos/Git-Khronos/issues/15) |
| 14 | P1 | GK-B014 | [Qualify hosted SSH authentication in the installed app](#gk-b014) | R | [#16](https://github.com/Git-Khronos/Git-Khronos/issues/16) |
| 15 | P2 | GK-B015 | [Qualify hard-reset recovery after interruption](#gk-b015) | S | [#17](https://github.com/Git-Khronos/Git-Khronos/issues/17) |
| 16 | P2 | GK-B016 | [Qualify keyboard tab reorder, close and reopen across workspaces](#gk-b016) | D | [#18](https://github.com/Git-Khronos/Git-Khronos/issues/18) |
| 17 | P2 | GK-B017 | [Qualify push reconciliation after the server changes state but the reply is lost](#gk-b017) | S | [#19](https://github.com/Git-Khronos/Git-Khronos/issues/19) |
| 18 | P2 | GK-B018 | [Qualify restart during conflicted multi-commit replay](#gk-b018) | S | [#20](https://github.com/Git-Khronos/Git-Khronos/issues/20) |
| 19 | P2 | GK-B019 | [Qualify stale worktree move, remove and repair reviews](#gk-b019) | S | [#21](https://github.com/Git-Khronos/Git-Khronos/issues/21) |
| 20 | P2 | GK-B020 | [Stash multiple reviewed hunks from tracked files](#gk-b020) | D | [#22](https://github.com/Git-Khronos/Git-Khronos/issues/22) |
| 21 | P2 | GK-B021 | [Attribute first usable input in very large commit diffs](#gk-b021) | P | [#23](https://github.com/Git-Khronos/Git-Khronos/issues/23) |
| 22 | P2 | GK-B022 | [Expose reviewed shallow and partial options in batch clone](#gk-b022) | D | [#24](https://github.com/Git-Khronos/Git-Khronos/issues/24) |
| 23 | P2 | GK-B023 | [Extend the opt-in first-status race matrix to leave and revisit the same checkout](#gk-b023) | S | [#25](https://github.com/Git-Khronos/Git-Khronos/issues/25) |
| 24 | P2 | GK-B024 | [Measure graph wheel-scroll tail under active author and ref filters](#gk-b024) | P | [#26](https://github.com/Git-Khronos/Git-Khronos/issues/26) |
| 25 | P2 | GK-B025 | [Prove Desktop CI qualifies the exact candidate archive](#gk-b025) | R | [#27](https://github.com/Git-Khronos/Git-Khronos/issues/27) |
| 26 | P2 | GK-B026 | [Qualify branch deletion after ref or worktree ownership moves](#gk-b026) | S | [#28](https://github.com/Git-Khronos/Git-Khronos/issues/28) |
| 27 | P2 | GK-B027 | [Qualify committing with a canceled or rejected Git hook](#gk-b027) | S | [#29](https://github.com/Git-Khronos/Git-Khronos/issues/29) |
| 28 | P2 | GK-B028 | [Qualify editor save and stage against an external rewrite](#gk-b028) | S | [#30](https://github.com/Git-Khronos/Git-Khronos/issues/30) |
| 29 | P2 | GK-B029 | [Reduce verified warm Changes recap cost without stale Git totals](#gk-b029) | P | [#31](https://github.com/Git-Khronos/Git-Khronos/issues/31) |
| 30 | P2 | GK-B030 | [Verify merge preview matches Git for rename and conflict cases](#gk-b030) | S | [#32](https://github.com/Git-Khronos/Git-Khronos/issues/32) |
| 31 | P2 | GK-B031 | [Stash reviewed selections across staged and unstaged hunks](#gk-b031) | D | [#33](https://github.com/Git-Khronos/Git-Khronos/issues/33) |
| 32 | P2 | GK-B032 | [Qualify focus return after canceled destructive reviews](#gk-b032) | D | [#34](https://github.com/Git-Khronos/Git-Khronos/issues/34) |
| 33 | P2 | GK-B033 | [Verify partial staging with missing final newline and CRLF](#gk-b033) | S | [#35](https://github.com/Git-Khronos/Git-Khronos/issues/35) |
| 34 | P2 | GK-B034 | [Qualify preferences and commit drafts across multi-workspace restart](#gk-b034) | D | [#36](https://github.com/Git-Khronos/Git-Khronos/issues/36) |
| 35 | P2 | GK-B035 | [Verify whitespace and wrap settings preserve exact staged line selection](#gk-b035) | D | [#37](https://github.com/Git-Khronos/Git-Khronos/issues/37) |
| 36 | P2 | GK-B036 | [Attach a range comparison after an interactive rebase resumes](#gk-b036) | D | [#38](https://github.com/Git-Khronos/Git-Khronos/issues/38) |
| 37 | P2 | GK-B037 | [Qualify mail-patch recovery across a restart](#gk-b037) | S | [#39](https://github.com/Git-Khronos/Git-Khronos/issues/39) |
| 38 | P2 | GK-B038 | [Verify published update feed from the exact published archive](#gk-b038) | R | [#40](https://github.com/Git-Khronos/Git-Khronos/issues/40) |
| 39 | P2 | GK-B039 | [Verify updater behavior on stale metadata and interrupted download](#gk-b039) | R | [#41](https://github.com/Git-Khronos/Git-Khronos/issues/41) |
| 40 | P2 | GK-B040 | [Navigate to exact parent revisions from a file rename](#gk-b040) | D | [#42](https://github.com/Git-Khronos/Git-Khronos/issues/42) |
| 41 | P2 | GK-B041 | [Qualify stale remote tag rename and deletion](#gk-b041) | S | [#43](https://github.com/Git-Khronos/Git-Khronos/issues/43) |
| 42 | P2 | GK-B042 | [Add user-configurable keyboard shortcuts with conflict detection](#gk-b042) | D | [#44](https://github.com/Git-Khronos/Git-Khronos/issues/44) |
| 43 | P2 | GK-B043 | [Calibrate visual presentation timing against renderer frame callbacks](#gk-b043) | P | [#45](https://github.com/Git-Khronos/Git-Khronos/issues/45) |
| 44 | P2 | GK-B044 | [Qualify canceled external signing prompts without a lingering operation](#gk-b044) | S | [#46](https://github.com/Git-Khronos/Git-Khronos/issues/46) |
| 45 | P2 | GK-B045 | [Qualify merge-parent selection when cherry-picking or reverting](#gk-b045) | S | [#47](https://github.com/Git-Khronos/Git-Khronos/issues/47) |
| 46 | P2 | GK-B046 | [Qualify nested dirty and conflicted submodule update refusals](#gk-b046) | S | [#48](https://github.com/Git-Khronos/Git-Khronos/issues/48) |
| 47 | P2 | GK-B047 | [Qualify stash apply and pop with index and untracked conflicts](#gk-b047) | S | [#49](https://github.com/Git-Khronos/Git-Khronos/issues/49) |
| 48 | P2 | GK-B048 | [Qualify unavailable OpenPGP and X.509 signers on commit and tag](#gk-b048) | S | [#50](https://github.com/Git-Khronos/Git-Khronos/issues/50) |
| 49 | P2 | GK-B049 | [Record exact archive identity for the Windows-pinned WSLg launcher](#gk-b049) | R | [#51](https://github.com/Git-Khronos/Git-Khronos/issues/51) |
| 50 | P2 | GK-B050 | [Verify sparse selection per linked worktree without touching excluded edits](#gk-b050) | S | [#52](https://github.com/Git-Khronos/Git-Khronos/issues/52) |
| 51 | P2 | GK-B051 | [Externalize user-visible strings in startup and core Git dialogs](#gk-b051) | D | [#53](https://github.com/Git-Khronos/Git-Khronos/issues/53) |
| 52 | P2 | GK-B052 | [Make merge comparison parent explicit in commit inspection](#gk-b052) | D | [#54](https://github.com/Git-Khronos/Git-Khronos/issues/54) |
| 53 | P2 | GK-B053 | [Qualify persisted graph filters across worktree visits](#gk-b053) | D | [#55](https://github.com/Git-Khronos/Git-Khronos/issues/55) |
| 54 | P2 | GK-B054 | [Verify combined history search filters across pages](#gk-b054) | D | [#56](https://github.com/Git-Khronos/Git-Khronos/issues/56) |
| 55 | P2 | GK-B055 | [Baseline large-history search responsiveness while results stream](#gk-b055) | P | [#57](https://github.com/Git-Khronos/Git-Khronos/issues/57) |
| 56 | P2 | GK-B056 | [Measure stage and unstage feedback when Changed Files spans virtual pages](#gk-b056) | P | [#58](https://github.com/Git-Khronos/Git-Khronos/issues/58) |
| 57 | P2 | GK-B057 | [Qualify alias and recent-entry persistence after a checkout moves](#gk-b057) | D | [#59](https://github.com/Git-Khronos/Git-Khronos/issues/59) |
| 58 | P2 | GK-B058 | [Qualify offline history and diff when promised blobs are missing](#gk-b058) | D | [#60](https://github.com/Git-Khronos/Git-Khronos/issues/60) |
| 59 | P2 | GK-B059 | [Verify graph, inspector and dialogs at compact and high-zoom layouts](#gk-b059) | D | [#61](https://github.com/Git-Khronos/Git-Khronos/issues/61) |
| 60 | P2 | GK-B060 | [Browse GitLab merge requests in the selected project and account](#gk-b060) | X | [#62](https://github.com/Git-Khronos/Git-Khronos/issues/62) |
| 61 | P2 | GK-B061 | [Establish signed Windows installer and native acceptance gates](#gk-b061) | X | [#63](https://github.com/Git-Khronos/Git-Khronos/issues/63) |
| 62 | P2 | GK-B062 | [Distinguish revealing present files from opening historical file content](#gk-b062) | D | [#64](https://github.com/Git-Khronos/Git-Khronos/issues/64) |
| 63 | P2 | GK-B063 | [Offer repository pull-request templates in creation review](#gk-b063) | X | [#65](https://github.com/Git-Khronos/Git-Khronos/issues/65) |
| 64 | P2 | GK-B064 | [Add paged GitHub pull-request filters for author and branch](#gk-b064) | X | [#66](https://github.com/Git-Khronos/Git-Khronos/issues/66) |
| 65 | P2 | GK-B065 | [Attach a reviewed GitLab fork remote after verifying ancestry](#gk-b065) | X | [#67](https://github.com/Git-Khronos/Git-Khronos/issues/67) |
| 66 | P2 | GK-B066 | [Bulk-select clone candidates from a hosted catalogue](#gk-b066) | X | [#68](https://github.com/Git-Khronos/Git-Khronos/issues/68) |
| 67 | P2 | GK-B067 | [Create a reviewed local branch from a GitHub issue](#gk-b067) | X | [#69](https://github.com/Git-Khronos/Git-Khronos/issues/69) |
| 68 | P2 | GK-B068 | [Explain Git LFS object availability and actionability in file details](#gk-b068) | D | [#70](https://github.com/Git-Khronos/Git-Khronos/issues/70) |
| 69 | P2 | GK-B069 | [Export and preview-import a portable workspace layout](#gk-b069) | D | [#71](https://github.com/Git-Khronos/Git-Khronos/issues/71) |
| 70 | P2 | GK-B070 | [Inspect bounded GitHub Actions job logs in the app](#gk-b070) | X | [#72](https://github.com/Git-Khronos/Git-Khronos/issues/72) |
| 71 | P2 | GK-B071 | [Measure reproducibility of two clean Debian package builds](#gk-b071) | R | [#73](https://github.com/Git-Khronos/Git-Khronos/issues/73) |
| 72 | P2 | GK-B072 | [Preview locally available LFS images without fetching](#gk-b072) | D | [#74](https://github.com/Git-Khronos/Git-Khronos/issues/74) |
| 73 | P2 | GK-B073 | [Preview repository-local versus global identity changes explicitly](#gk-b073) | D | [#75](https://github.com/Git-Khronos/Git-Khronos/issues/75) |
| 74 | P2 | GK-B074 | [Qualify hosted Git LFS transfers over private HTTPS and SSH](#gk-b074) | X | [#76](https://github.com/Git-Khronos/Git-Khronos/issues/76) |
| 75 | P2 | GK-B075 | [Qualify LFS prune with unavailable remote verification](#gk-b075) | S | [#77](https://github.com/Git-Khronos/Git-Khronos/issues/77) |
| 76 | P2 | GK-B076 | [Request GitHub reviewers with explicit account and repository scope](#gk-b076) | X | [#78](https://github.com/Git-Khronos/Git-Khronos/issues/78) |
| 77 | P2 | GK-B077 | [Show the exact commit list for a GitHub pull-request revision](#gk-b077) | X | [#79](https://github.com/Git-Khronos/Git-Khronos/issues/79) |
| 78 | P2 | GK-B078 | [Verify retained benchmark receipts can be replayed independently](#gk-b078) | R | [#80](https://github.com/Git-Khronos/Git-Khronos/issues/80) |
| 79 | P2 | GK-B079 | [Show opt-in hosted review status in Workspace Center](#gk-b079) | X | [#81](https://github.com/Git-Khronos/Git-Khronos/issues/81) |
| 80 | P3 | GK-B080 | [Qualify reduced-motion preferences for transition and progress states](#gk-b080) | D | [#82](https://github.com/Git-Khronos/Git-Khronos/issues/82) |
| 81 | P3 | GK-B081 | [Qualify terminal profile persistence and checkout intent after restart](#gk-b081) | D | [#83](https://github.com/Git-Khronos/Git-Khronos/issues/83) |
| 82 | P3 | GK-B082 | [Verify integrity results distinguish missing promised content from corruption](#gk-b082) | D | [#84](https://github.com/Git-Khronos/Git-Khronos/issues/84) |
| 83 | P3 | GK-B083 | [Open the exact submodule commit range from a gitlink change](#gk-b083) | D | [#85](https://github.com/Git-Khronos/Git-Khronos/issues/85) |
| 84 | P3 | GK-B084 | [Qualify external diff handoff from a historical rename](#gk-b084) | D | [#86](https://github.com/Git-Khronos/Git-Khronos/issues/86) |
| 85 | P3 | GK-B085 | [Qualify incremental bundle interoperability with standalone Git](#gk-b085) | D | [#87](https://github.com/Git-Khronos/Git-Khronos/issues/87) |
| 86 | P3 | GK-B086 | [Qualify live GitHub review decisions and checks across head changes](#gk-b086) | X | [#88](https://github.com/Git-Khronos/Git-Khronos/issues/88) |
| 87 | P3 | GK-B087 | [Qualify shallow deepen cancellation and retry against one selected remote](#gk-b087) | S | [#89](https://github.com/Git-Khronos/Git-Khronos/issues/89) |
| 88 | P3 | GK-B088 | [Specify a bounded read-only SVG diff preview](#gk-b088) | D | [#90](https://github.com/Git-Khronos/Git-Khronos/issues/90) |
| 89 | P3 | GK-B089 | [Verify provider-specific SSO and rate-limit recovery guidance](#gk-b089) | X | [#91](https://github.com/Git-Khronos/Git-Khronos/issues/91) |
| 90 | P3 | GK-B090 | [Verify uninstall preserves user Git and explicit reinstallation boundaries](#gk-b090) | R | [#92](https://github.com/Git-Khronos/Git-Khronos/issues/92) |
| 91 | P3 | GK-B091 | [Establish notarized macOS package acceptance gates](#gk-b091) | X | [#93](https://github.com/Git-Khronos/Git-Khronos/issues/93) |
| 92 | P3 | GK-B092 | [Qualify experimental AppImage for distribution](#gk-b092) | X | [#94](https://github.com/Git-Khronos/Git-Khronos/issues/94) |
| 93 | P3 | GK-B093 | [Qualify installed RPM on an owned supported desktop](#gk-b093) | X | [#95](https://github.com/Git-Khronos/Git-Khronos/issues/95) |
| 94 | P3 | GK-B094 | [Close and reopen a GitHub pull request after explicit review](#gk-b094) | X | [#96](https://github.com/Git-Khronos/Git-Khronos/issues/96) |
| 95 | P3 | GK-B095 | [Offer separately reviewed source branch cleanup after a merged PR](#gk-b095) | X | [#97](https://github.com/Git-Khronos/Git-Khronos/issues/97) |
| 96 | P3 | GK-B096 | [Send a reviewed GitLab merge-request comment](#gk-b096) | X | [#98](https://github.com/Git-Khronos/Git-Khronos/issues/98) |
| 97 | P3 | GK-B097 | [Qualify safe Windows working-file edit and save](#gk-b097) | X | [#99](https://github.com/Git-Khronos/Git-Khronos/issues/99) |
| 98 | P3 | GK-B098 | [Verify cover-letter capability fallback across Git versions](#gk-b098) | D | [#100](https://github.com/Git-Khronos/Git-Khronos/issues/100) |
| 99 | P3 | GK-B099 | [Specify read-only discovery for stacked review requests](#gk-b099) | X | [#101](https://github.com/Git-Khronos/Git-Khronos/issues/101) |
| 100 | P3 | GK-B100 | [Review and edit a GitHub issue title or body in-app](#gk-b100) | X | [#102](https://github.com/Git-Khronos/Git-Khronos/issues/102) |

## Acceptance by item

### GK-B001

**Investigate the 100k-commit WSLg changed-file restore tail** · Rollout gate · P0 · score 31 (impact 5, frequency 5, evidence 3, unblock 3; effort 3/3)

The checkout-anchored first-status experiment has failed the overall WSLg rollout gate; the historical 100k tail was mostly after native status was ready. This is the rollout tracker, distinct from frame attribution and perceived progress.

**Acceptance:** Run the unchanged qualification protocol with checksum-pinned archives and 30 cold restores per archive per size. Require first-file p95 at least 25% lower and graph p95 no more than 5% worse at both 20k and 100k; otherwise leave the flag off and record the failing margins.

**Evidence:** [performance-benchmarks.md](performance-benchmarks.md#checkout-anchored-first-status-experiment) · **Dependencies:** None.

### GK-B002

**Qualify signed upgrade recovery during unpack and configuration** · Qualification · P0 · score 29 (impact 5, frequency 4, evidence 3, unblock 3; effort 3/3)

Recovery before unpack passed, but interruption during unpack or configuration is not qualified. This is a release gate, not evidence that the installer currently corrupts data.

**Acceptance:** In disposable VMs interrupt a publisher-signed Debian upgrade at each unsupported phase; verify package-manager recovery, installed digest and launch, and preserved saved workspaces without duplicate updates.

**Evidence:** [ROADMAP.md](../ROADMAP.md#near-term-priorities) · **Dependencies:** None.

### GK-B003

**Qualify the exact publisher Debian archive across supported distributions** · Qualification · P0 · score 29 (impact 5, frequency 4, evidence 3, unblock 3; effort 3/3)

Prior local/test-key package results do not qualify the next publisher archive, even with the same version string.

**Acceptance:** Install, launch, verify artifact and executable identity, and uninstall the same publisher archive on the documented Ubuntu and Debian baselines. Capture compatibility and launcher checks per OS.

**Evidence:** [ROADMAP.md](../ROADMAP.md#linux-daily-driver-beta--in-progress) · **Dependencies:** [GK-B004](#gk-b004).

### GK-B004

**Verify the release payload's dependency notices and source availability** · Qualification · P0 · score 27 (impact 5, frequency 3, evidence 3, unblock 3; effort 3/3)

A lockfile inventory and presence of notices do not prove coverage of the exact shipped archive.

**Acceptance:** Before publication, reconcile the linked and bundled package contents with its SBOM, upstream notices and source-availability records; independently review any unresolved obligations.

**Evidence:** [production-readiness.md](production-readiness.md#acceptance-limits-that-remain-explicit) · **Dependencies:** None.

### GK-B005

**Attribute the WSLg WebKit frame-delivery gap during cold restore** · Investigation · P1 · score 28 (impact 4, frequency 5, evidence 3, unblock 3; effort 3/3)

Graph DOM and frame callbacks were separated while WebKit main-thread CPU was busy. The stack and negative CSS experiments do not identify a paint owner for every recurrence.

**Acceptance:** Reproduce on owned nonforeground WSLg; align DOM, frame and process clocks; verify computed styles on the specific nodes or layer and test one override at a time. Preserve negative results and distinguish callbacks from compositor presentation.

**Evidence:** [performance-benchmarks.md](performance-benchmarks.md#graph-callback-versus-ordinary-frame-delivery) · **Dependencies:** None.

### GK-B006

**Add recovery-backed nested hunk discard on Linux** · Enhancement · P1 · score 27 (impact 5, frequency 4, evidence 3, unblock 1; effort 2/3)

Nested whole-file discard already worked for eligible files; reviewed nested hunk discard now uses the same confined Linux x86-64 writer. Nested individual-line discard remains out of scope.

**Acceptance:** Discard only reviewed hunks of an eligible nested tracked file, including undo after restart; leave adjacent edits and staged content byte-identical and refuse drift.

**Evidence:** [Packaged acceptance](linux-acceptance.md#focused-selection-from-a-blocked-discard-review) for implementation commit `1d3eac42` · **Dependencies:** None.

### GK-B007

**Attribute and reduce uncached workspace switch time to destination graph** · Investigation · P1 · score 27 (impact 4, frequency 5, evidence 3, unblock 2; effort 2/3)

The packaged trusted private-display runs identify uncached workspace visits as the slowest warm action measured; acknowledgment and destination readiness are different signals.

**Acceptance:** Correlate native completion, reply delivery, destination rendering and frame callback in reproducible controls. Retain a production change only after a same-scope package comparison preserves cached visits and history ordering.

**Evidence:** [Current package replay](performance-benchmarks.md#current-package-regression-replay) verified a 22.0% uncached median improvement, similar cached medians, and exact same-checkout history ordering. · **Dependencies:** None.

### GK-B008

**Measure and improve visible feedback during cold workspace restore** · Investigation · P1 · score 27 (impact 4, frequency 5, evidence 3, unblock 2; effort 2/3)

The named pending checkout improved feedback in packaged WebKit, but actual presentation and input acknowledgment during the wait are separate from graph and file timings.

**Acceptance:** Measure window map, meaningful visible progress and trusted input separately, including held and failed restores; preserve focus and polite announcements and report presentation only when measured.

**Evidence:** [performance-benchmarks.md](performance-benchmarks.md#feedback-while-a-saved-checkout-opens) · **Dependencies:** None.

### GK-B009

**Measure first visual feedback for warm graph and file interactions** · Investigation · P1 · score 27 (impact 4, frequency 5, evidence 3, unblock 2; effort 2/3)

A trusted private-display harness now observes graph navigation and changed-file selection, but those DOM timings are not presentation or a WSLg tail distribution.

**Acceptance:** Measure trusted input acknowledgment separately from settled results across tab, graph and file journeys. Use comparable samples at both fixture sizes and report timing distributions and observation limits.

**Evidence:** [384 packaged warm actions](performance-benchmarks.md#separating-warm-acknowledgment-from-completion) measured both input methods and fixture sizes, confirmed focus continuity, and separated the file acknowledgment from diff readiness. · **Dependencies:** None.

### GK-B010

**Qualify screen-reader operation on an installed Linux desktop** · Qualification · P1 · score 27 (impact 4, frequency 5, evidence 3, unblock 2; effort 3/3)

The structural audit is not assistive-technology qualification on a real desktop.

**Acceptance:** With Orca, open an owned checkout, navigate graph and changes, stage a file, and cancel a destructive review; record focus, speech and any blocking gaps.

**Evidence:** [Installed Orca daily-driver journey](linux-acceptance.md#installed-orca-daily-driver-journey), with packaged retests of the discard announcement and staging focus fixes · **Dependencies:** None.

### GK-B011

**Expose a searchable keyboard shortcut reference** · Enhancement · P1 · score 26 (impact 4, frequency 5, evidence 2, unblock 2; effort 1/3)

The parity audit calls out discovery of commands and shortcuts rather than assuming menu hints are sufficient.

**Acceptance:** Provide a keyboard-openable searchable reference sourced from the actual registered bindings; flag conflicts and distinguish selection-specific actions.

**Evidence:** [Packaged shortcut reference](linux-acceptance.md#registered-keyboard-shortcut-reference-and-independent-terminal-chords) · [git-feature-parity.md · U01](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L449) · **Dependencies:** None.

### GK-B012

**Complete the Merge Tool journey with keyboard and focus restoration** · Qualification · P1 · score 26 (impact 4, frequency 5, evidence 2, unblock 2; effort 2/3)

Packaged conflict-type coverage does not establish keyboard-only entry, side choice, save and separately reviewed staging.

**Acceptance:** Resolve a text conflict from the keyboard, return focus to the owning conflict, and prove saving a draft leaves the index unmerged until a separate reviewed action.

**Evidence:** [Packaged keyboard Merge Tool journey](linux-acceptance.md#keyboard-only-merge-tool-text-conflict-journey) · [git-feature-parity.md · G20](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L271) · **Dependencies:** None.

### GK-B013

**Qualify a private HTTPS remote with installed credential helpers** · Qualification · P1 · score 26 (impact 4, frequency 4, evidence 3, unblock 3; effort 2/3)

Prior public-remote and loopback qualification does not prove private hosted HTTPS through the installed launcher.

**Acceptance:** Fetch and push a disposable private remote using an approved helper, exercise rejection and cancellation, and verify the app does not persist or log credentials.

**Evidence:** [authentication.md](authentication.md) · **Dependencies:** None.

### GK-B014

**Qualify hosted SSH authentication in the installed app** · Qualification · P1 · score 26 (impact 4, frequency 4, evidence 3, unblock 3; effort 2/3)

Loopback OpenSSH tests do not establish hosted SSH usage from a system-installed launcher.

**Acceptance:** Use an owned hosted remote and scoped SSH identity to verify trust prompts, fetch/push, cancellation and credential isolation from the installed desktop.

**Evidence:** [authentication.md](authentication.md) · **Dependencies:** None.

### GK-B015

**Qualify hard-reset recovery after interruption** · Qualification · P2 · score 25 (impact 5, frequency 3, evidence 2, unblock 2; effort 2/3)

Destructive reset and recovery have partial coverage; generic undo support does not prove hard-reset recovery under interruption.

**Acceptance:** Using owned Git fixtures and extracted UI, interrupt the supported reviewed hard reset at durable boundaries; verify original ref and checkout recovery where guaranteed, and explicit refusal otherwise.

**Evidence:** [Packaged interrupted hard reset](linux-acceptance.md#reviewed-hard-reset-interruption) · [git-feature-parity.md · G17](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L268) · **Dependencies:** None.

### GK-B016

**Qualify keyboard tab reorder, close and reopen across workspaces** · Qualification · P2 · score 25 (impact 4, frequency 5, evidence 2, unblock 1; effort 2/3)

Persisted tab grouping and individual keyboard actions do not establish the whole multi-workspace keyboard lifecycle.

**Acceptance:** Reorder tabs without a mouse, close and reopen in the originating workspace after visiting another, and check focus plus saved order.

**Evidence:** [Packaged keyboard tab lifecycle](linux-acceptance.md#keyboard-tab-lifecycle-across-workspaces) · [git-feature-parity.md · G02](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L253) · **Dependencies:** None.

### GK-B017

**Qualify push reconciliation after the server changes state but the reply is lost** · Qualification · P2 · score 25 (impact 5, frequency 3, evidence 2, unblock 2; effort 2/3)

Uncertain writes must not be reported as success or automatically replayed. A normal push test cannot prove that boundary.

**Acceptance:** With owned remotes, drop delivery before and after ref update; verify the UI distinguishes unknown outcomes, re-reads the exact ref, and does not retry the write automatically.

**Evidence:** [Packaged push read-back](linux-acceptance.md#scoped-push-read-back-after-a-lost-reply) · [git-feature-parity.md · U08](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L456) · **Dependencies:** None.

### GK-B018

**Qualify restart during conflicted multi-commit replay** · Qualification · P2 · score 25 (impact 5, frequency 3, evidence 2, unblock 2; effort 2/3)

Individual replay and conflict behaviors do not prove restart during an ordered multi-commit cherry-pick or revert.

**Acceptance:** Restart between conflicting commits and verify the exact pending Git sequence, draft and index state; prove Continue and Abort in separate fixtures without duplicate commits.

**Evidence:** [Packaged ordered cherry-pick restart](linux-acceptance.md#restart-during-an-ordered-cherry-pick) · [git-feature-parity.md · G16](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L267) · **Dependencies:** None.

### GK-B019

**Qualify stale worktree move, remove and repair reviews** · Qualification · P2 · score 25 (impact 5, frequency 3, evidence 2, unblock 2; effort 2/3)

Worktree registration and lock coverage does not settle combined operation, collision and ownership changes.

**Acceptance:** Swap the registration, path or lock after review on owned checkouts; verify stale commands are refused and both checkouts' refs, bytes and registration survive.

**Evidence:** [Packaged stale worktree reviews](linux-acceptance.md#stale-worktree-move-remove-and-repair-reviews) · [git-feature-parity.md · G23](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L274) · **Dependencies:** None.

### GK-B020

**Stash multiple reviewed hunks from tracked files** · Enhancement · P2 · score 25 (impact 4, frequency 4, evidence 3, unblock 2; effort 2/3)

The selected-hunk workflow accepts one unstaged hunk; several independent hunks require separate manual steps.

**Acceptance:** Save multiple chosen nonoverlapping hunks as one stash, preserve unselected edits and index entries, and abort on stale review with no new stash.

**Evidence:** [git-feature-parity.md · G18](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L269) · **Dependencies:** None.

**Local verification:** [Packaged multi-file hunk stash](linux-acceptance.md#reviewed-multi-file-hunk-stash), implementation `7678df41` and `dc7d423f`, qualification `fb9ef2cd`.

### GK-B021

**Attribute first usable input in very large commit diffs** · Investigation · P2 · score 24 (impact 4, frequency 4, evidence 2, unblock 2; effort 2/3)

Earlier diff trials separate row construction from first input; reducing element count alone did not establish a consistently faster opening.

**Acceptance:** Measure render markers and first trusted keyboard/pointer result for large Hunk, Inline and Split views; compare an isolated change only if actual usability improves.

**Evidence:** [performance-benchmarks.md](performance-benchmarks.md#commit-preview) · **Dependencies:** None.

**Local verification:** [Packaged six-cell baseline](performance-benchmarks.md#packaged-six-cell-baseline): 60 trusted-input samples. No production change or comparison claim.

### GK-B022

**Expose reviewed shallow and partial options in batch clone** · Enhancement · P2 · score 24 (impact 4, frequency 4, evidence 3, unblock 1; effort 2/3)

Single clone supports options that batch clone lacks; applying options globally could silently change unrelated entries.

**Acceptance:** Preview per-entry branch, depth and partial-filter scope and verify cancellation, unsupported servers and preserved successful siblings.

**Evidence:** [git-feature-parity.md](git-feature-parity.md#git-command-coverage-and-runtime-limits) · **Dependencies:** None.

**Local verification:** [Packaged per-repository clone scope](linux-acceptance.md#per-repository-clone-scope-in-a-workspace-queue), implementation `4f8e4c18`.

### GK-B023

**Extend the opt-in first-status race matrix to leave and revisit the same checkout** · Qualification · P2 · score 24 (impact 4, frequency 4, evidence 2, unblock 2; effort 2/3)

The existing anchor and visit guard is safety-critical; additional overlapping delivery cases should be verified before broadly enabling the feature.

**Acceptance:** Exercise held success/error across workspace leave-and-return and close/reopen with same HEAD and changed checkout; only the current visit may publish. Run focused source and exact-package tests.

**Evidence:** [state-machines.md](state-machines.md) · **Dependencies:** None.

**Local verification:** [Packaged first-status visit matrix](linux-acceptance.md#first-status-visit-retirement-with-held-packaged-replies).

### GK-B024

**Measure graph wheel-scroll tail under active author and ref filters** · Investigation · P2 · score 24 (impact 4, frequency 4, evidence 2, unblock 2; effort 2/3)

The existing scroll trial does not by itself qualify slow tails when filtering and paging overlap.

**Acceptance:** Use trusted wheel input in packaged WebKit with representative filters, record frame gaps and mounted rows at 20k/100k, and preserve label readability, selection and pagination.

**Evidence:** [performance-benchmarks.md](performance-benchmarks.md#rapid-wheel-scrolling-in-a-large-history) · **Dependencies:** None.

**Local verification:** [Packaged author/ref paging-wheel comparison](performance-benchmarks.md#rapid-wheel-scrolling-across-pages-with-author-and-ref-filters), 40 trusted bursts with native page overlap and no shipping graph change.

### GK-B025

**Prove Desktop CI qualifies the exact candidate archive** · Qualification · P2 · score 24 (impact 4, frequency 4, evidence 2, unblock 2; effort 2/3)

Renderer-only success or a matching version string must not be interpreted as exact-package acceptance.

**Acceptance:** Demonstrate the native job verifies incoming commit and SHA-256, rejects substituted bytes, uploads bounded diagnostics, and exposes the gate result in the main CI summary.

**Evidence:** [ROADMAP.md](../ROADMAP.md#near-term-priorities) · **Dependencies:** None.

**Verification:** [Hosted Jammy native gate and local substitution replay](linux-acceptance.md#desktop-ci-package-identity-and-bounded-diagnostics). Separate installed checks failed; this is not release acceptance.

### GK-B026

**Qualify branch deletion after ref or worktree ownership moves** · Qualification · P2 · score 24 (impact 5, frequency 3, evidence 2, unblock 1; effort 2/3)

Branch action and occupied-checkout coverage is partial across destructive preconditions.

**Acceptance:** Move the reviewed branch ref or occupy it in a second checkout; require a stale refusal without deleting any branch or altering either checkout.

**Evidence:** [git-feature-parity.md · G12](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L263) · **Dependencies:** None.

**Local verification:** [Packaged stale local branch deletion](linux-acceptance.md#stale-local-branch-deletion-after-ref-or-checkout-changes).

### GK-B027

**Qualify committing with a canceled or rejected Git hook** · Qualification · P2 · score 24 (impact 4, frequency 4, evidence 2, unblock 2; effort 2/3)

Hook execution and refusal have coverage, but preservation through cancel, retry and draft recovery still needs an exact-package journey.

**Acceptance:** Use held and failing hooks in an owned repo; verify no commit on cancellation or rejection, no silent bypass, preserved draft and staged bytes, and exact commit on explicit retry.

**Evidence:** [git-feature-parity.md · G25](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L276) · **Dependencies:** None.

**Local verification:** [Packaged commit-hook cancellation and refusal](linux-acceptance.md#canceling-or-rejecting-git-commit-hooks), implementation `bae3cae9`.

### GK-B028

**Qualify editor save and stage against an external rewrite** · Qualification · P2 · score 24 (impact 5, frequency 3, evidence 2, unblock 1; effort 2/3)

Save and Stage Saved are separate; an external writer can retire the reviewed content between those operations.

**Acceptance:** Hold reviewed Save and Stage requests, rewrite the file or index externally, and verify stale refusal or deliberate re-review with unchanged unrelated bytes and index entries.

**Evidence:** [git-feature-parity.md · G29](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L280) · **Dependencies:** None.

**Local verification:** [Packaged guarded editor staging](linux-acceptance.md#guarded-editor-staging), implementation `430a6ff1` and `c8a51f60`. Both previously reproduced overwrite races now refuse without publishing a replacement index.

### GK-B029

**Reduce verified warm Changes recap cost without stale Git totals** · Investigation · P2 · score 24 (impact 3, frequency 5, evidence 3, unblock 2; effort 2/3)

[Timed staged and unstaged edits](performance-benchmarks.md#separate-staged-and-unstaged-edits-before-warm-changes-returns) retained exact totals in 144 visits. Duplicate reads were rare; no faster production path has been established.

**Scheduling trial:** [288 packaged visits](performance-benchmarks.md#faster-git-completion-did-not-advance-the-packaged-recap-frame-31) verified exact totals. At 128 edits the median Git span fell by 6.13 ms but both labels appeared at 85 rather than 83 ms. The candidate was not retained.

**Acceptance:** Repeat with realistic repositories, identify avoidable work, and compare exact totals and timings for both staged and unstaged updates. Do not repack user repositories or cache by path/status alone.

**Evidence:** [performance-benchmarks.md](performance-benchmarks.md#pairing-warm-file-returns-with-native-git) · **Dependencies:** None.

**Investigation complete:** On 406- and 1,006-path source fixtures, edits changed the correct totals even when status codes and paths stayed identical. [Starting untracked counts on the first free worker](performance-benchmarks.md#counting-untracked-files-on-the-first-free-worker-31) removed a real wait, but did not consistently advance the frame. Keep the [mixed-edit regression](https://github.com/Git-Khronos/Git-Khronos/commit/e960d348f1e7f46f9e66aee1b02e24855c082707), not the scheduler or a status-only cache. The [post-Git interval](performance-benchmarks.md#splitting-the-post-git-interval) remains unexplained; this finding is not a startup improvement.

**Rejected candidate:** [Bounded wait for a pending status reply](performance-benchmarks.md#bounded-wait-for-a-pending-status-reply-not-retained). It eliminated repeat requests in a forced short overlap but delayed dispatch and completion in the forced long overlap, with no demonstrated gain on ordinary returns.

### GK-B030

**Verify merge preview matches Git for rename and conflict cases** · Qualification · P2 · score 24 (impact 4, frequency 4, evidence 2, unblock 2; effort 2/3)

Clean preview fixtures do not establish agreement for renames, add/add and modify/delete conflicts.

**Acceptance:** Compare independent preview and a real merge on duplicate owned fixtures with exact conflict paths and stages; preview must not change HEAD, index or files.

**Evidence:** [git-feature-parity.md · G14](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L265) · **Dependencies:** None.

**Local verification:** [Packaged merge-preview parity against Git](linux-acceptance.md#merge-preview-parity-against-git). Four owned cases matched the real merge verdict and exact conflict paths, kept the preview checkout unchanged, and verified the oracle's exact conflict stages.

### GK-B031

**Stash reviewed selections across staged and unstaged hunks** · Enhancement · P2 · score 24 (impact 4, frequency 4, evidence 3, unblock 1; effort 3/3)

The app does not offer mixed staged and unstaged hunk selection; overlapping hunks need explicit scope.

**Acceptance:** Support only independently reviewable staged and unstaged selections, reject overlap or stale state, and prove staged/unstaged scopes can be restored independently without unrelated changes.

**Evidence:** [git-feature-parity.md · G18](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L269) · **Dependencies:** [GK-B020](#gk-b020).

**Local verification:** [Packaged mixed hunk stash](linux-acceptance.md#reviewed-mixed-staged-and-unstaged-hunk-stash). The Linux app reviews both sides of one file in a single checkout-scoped queue. The two sides are stored separately, overlap and drift are refused before publication, and only the selected edits are removed. Native tests restore the two scopes independently with stock Git.

### GK-B032

**Qualify focus return after canceled destructive reviews** · Qualification · P2 · score 23 (impact 4, frequency 4, evidence 2, unblock 1; effort 1/3)

Independent reviews can be opened from virtualized or replaced controls; cancellation must not strand keyboard focus.

**Acceptance:** Cancel from the graph, file list and branch menu after any opener unmount; confirm focus returns to the current semantic owner and no Git write occurs.

**Evidence:** [git-feature-parity.md · U01](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L449) · **Dependencies:** None.

**Local verification:** [Packaged destructive-review focus return](linux-acceptance.md#focus-return-after-canceling-destructive-reviews). Escape resolves a replacement control or the current source region without changing the selection, scroll position, or checkout.

### GK-B033

**Verify partial staging with missing final newline and CRLF** · Qualification · P2 · score 23 (impact 4, frequency 4, evidence 2, unblock 1; effort 1/3)

Whole-file and ordinary hunk checks do not prove exact partial staging for differing line endings.

**Acceptance:** On duplicate repositories compare index bytes after selected coordinate-level stage/unstage operations to Git; preserve remaining working bytes, no-final-newline and CRLF.

**Evidence:** [git-feature-parity.md · G06](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L257) · **Dependencies:** None.

**Local verification:** [Packaged byte-exact partial staging](linux-acceptance.md#byte-exact-partial-staging-across-line-endings). The exact staged blob and index entries match an independent Git checkout after both line operations for LF and CRLF, with and without a final newline.

### GK-B034

**Qualify preferences and commit drafts across multi-workspace restart** · Qualification · P2 · score 23 (impact 4, frequency 4, evidence 2, unblock 1; effort 2/3)

Draft recovery in one checkout does not prove restoring multiple workspace visits and view preferences without replaying mutations.

**Acceptance:** Restart on an owned dirty workspace with another inactive draft; verify exact active checkout, independent drafts and preferences and no Git writes on restore.

**Evidence:** [git-feature-parity.md · U04](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L452) · **Dependencies:** None.

**Local verification:** [Packaged workspace draft restart](linux-acceptance.md#commit-drafts-and-preferences-across-a-workspace-restart). The active checkout, Tree preference and all three drafts returned, including independent drafts for the same checkout in two workspaces. Restoration did not mutate Git or restore one-shot push consent.

### GK-B035

**Verify whitespace and wrap settings preserve exact staged line selection** · Qualification · P2 · score 22 (impact 3, frequency 5, evidence 2, unblock 1; effort 1/3)

Displayed comparison options and selected-line mutation can disagree if visual row positions are mistaken for patch coordinates.

**Acceptance:** Exercise changing wrap, whitespace and split modes with a multiline selection; patch only the originally reviewed lines or explicitly invalidate the selection.

**Evidence:** [git-feature-parity.md · G08](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L259) · **Dependencies:** None.

**Local verification:** [Packaged diff selection across layouts](linux-acceptance.md#selection-survives-diff-layout-and-whitespace-display-changes). Wrap, tab width, inline, hunk and split preserve the reviewed patch and change indices. Split visibly marks both sides, and only the selected lines are staged.

### GK-B036

**Attach a range comparison after an interactive rebase resumes** · Enhancement · P2 · score 22 (impact 4, frequency 3, evidence 3, unblock 1; effort 2/3)

Activity comparison currently excludes operations that finish after a Git stop.

**Acceptance:** After a reviewed linear rebase stops and later continues, attach an exact bounded before/after comparison to that activity only; leave unsupported topology explicit.

**Evidence:** [git-feature-parity.md](git-feature-parity.md#git-command-coverage-and-runtime-limits) · **Dependencies:** None.

**Local verification:** [Packaged resumed rebase comparison](linux-acceptance.md#range-comparison-after-continuing-a-reviewed-rebase). After restarting at an Edit stop, only the completed continuation offered the exact Git range diff. Missing or unsupported evidence does not block Continue or advertise a comparison.

### GK-B037

**Qualify mail-patch recovery across a restart** · Qualification · P2 · score 22 (impact 5, frequency 2, evidence 2, unblock 1; effort 2/3)

Git am Continue, Skip and Abort exist; the durable restart workflow needs separate package evidence.

**Acceptance:** Restart during a conflicting mail series, verify original tip and operation scope, then exercise Continue, Skip and Abort independently against Git.

**Evidence:** [git-feature-parity.md · G26](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L277) · **Dependencies:** None.

**Local verification:** [Packaged mail-patch restart recovery](linux-acceptance.md#mail-patch-recovery-after-a-process-restart). Continue, Skip, and Abort each matched stock Git after a real restart; the original tip, paused state, and checkout scope were preserved.

### GK-B038

**Verify published update feed from the exact published archive** · Qualification · P2 · score 22 (impact 4, frequency 3, evidence 2, unblock 2; effort 2/3)

A staging feed check does not prove published release bytes and installer eligibility are consistent.

**Acceptance:** Verify an approved release's publisher signature, feed manifest, downloadable digest and installed version against the same archive with an isolated update client.

**Evidence:** [ROADMAP.md](../ROADMAP.md#near-term-priorities) · **Dependencies:** None.

**Local verification:** [Published v0.2.0 feed qualification](specifications/application-updates.md#verify-automatic-updates-after-the-first-signed-release). The release signature, tag manifest, live feed download and installed executable matched the exact published archive. Isolated older and same-version clients verified the expected offer and no-offer paths.

### GK-B039

**Verify updater behavior on stale metadata and interrupted download** · Qualification · P2 · score 22 (impact 4, frequency 3, evidence 2, unblock 2; effort 2/3)

Signed upgrade and dpkg recovery journeys do not validate resume/retry when downloaded data or feed metadata changes.

**Acceptance:** Using owned signed feeds, check interrupted download, changed digest and superseded version; no unverified archive is offered for installation and retry resolves the reviewed release.

**Evidence:** [Signed updater recovery qualification](specifications/application-updates.md#verify-automatic-updates-after-the-first-signed-release) · **Dependencies:** None.

### GK-B040

**Navigate to exact parent revisions from a file rename** · Enhancement · P2 · score 21 (impact 3, frequency 4, evidence 3, unblock 1; effort 1/3)

File History follows renames and exposes exact copied paths, but additional parent/revision navigation remains open.

**Acceptance:** Open the correct parent file and path from a renamed row across one- and two-parent commits, including deletion and absent-file cases.

**Evidence:** [Packaged exact parent versions](linux-acceptance.md#exact-parent-versions-in-file-history) · **Dependencies:** None.

### GK-B041

**Qualify stale remote tag rename and deletion** · Qualification · P2 · score 21 (impact 4, frequency 3, evidence 2, unblock 1; effort 1/3)

Packaged happy paths do not establish what happens if a reviewed remote tag OID changes concurrently.

**Acceptance:** Move the remote tag between preview and dispatch in an owned fixture; verify pinned-scope refusal, no unrelated ref changes, and a fresh review for retry.

**Evidence:** [Packaged stale remote tag reviews](linux-acceptance.md#stale-remote-tag-rename-and-deletion) · **Dependencies:** None.

### GK-B042

**Add user-configurable keyboard shortcuts with conflict detection** · Enhancement · P2 · score 21 (impact 3, frequency 4, evidence 3, unblock 1; effort 2/3)

The capability matrix leaves shortcut configurability open; fixed defaults can collide with desktop or accessibility conventions.

**Acceptance:** Allow remapping and restoring defaults, detect conflicting bindings by context, and retain editor text entry, browser defaults and keyboard-only navigation.

**Evidence:** [Packaged custom application shortcut checks](linux-acceptance.md#custom-application-shortcuts) · **Dependencies:** [GK-B011](#gk-b011).

### GK-B043

**Calibrate visual presentation timing against renderer frame callbacks** · Investigation · P2 · score 21 (impact 3, frequency 4, evidence 2, unblock 2; effort 2/3)

DOM and callback timing do not measure screen presentation. Existing investigations need a validated presentation method before making paint claims.

**Acceptance:** In an owned display, match a known high-contrast frame transition to presentation timestamps and bound observer overhead; report separately from callback timing and do not infer WSLg equivalence.

**Evidence:** [Virtual display pixel calibration](performance-benchmarks.md#virtual-display-pixel-calibration) · **Dependencies:** None.

### GK-B044

**Qualify canceled external signing prompts without a lingering operation** · Qualification · P2 · score 21 (impact 4, frequency 3, evidence 2, unblock 1; effort 2/3)

A successful signing round-trip and missing-key error do not cover a canceled signer prompt.

**Acceptance:** Cancel a legitimately configured signer prompt in an owned environment and verify the UI recovers, no ref moves, and an intentional second attempt is usable.

**Evidence:** [Packaged canceled signing prompt](linux-acceptance.md#canceled-external-signing-prompt) · **Dependencies:** None.

### GK-B045

**Qualify merge-parent selection when cherry-picking or reverting** · Qualification · P2 · score 21 (impact 4, frequency 3, evidence 2, unblock 1; effort 2/3)

These Git writes require a distinct parent choice; browsing first-parent diffs alone does not qualify command scope.

**Acceptance:** Verify each selected parent against native Git with conflicting and clean cases, refuse stale commit selection, and preserve unrelated staged work.

**Evidence:** [Packaged merge-parent cherry-pick and revert](linux-acceptance.md#merge-parent-cherry-pick-and-revert) · **Dependencies:** None.

### GK-B046

**Qualify nested dirty and conflicted submodule update refusals** · Qualification · P2 · score 21 (impact 4, frequency 3, evidence 2, unblock 1; effort 2/3)

Normal submodule management does not cover nested dirty and conflicted states; no background update is intended.

**Acceptance:** Exercise explicit updates with nested edits, detached HEAD and conflicts; refuse unsafe scope, identify the affected checkout, and preserve nested bytes and index.

**Evidence:** [Packaged nested explicit submodule updates](linux-acceptance.md#nested-explicit-submodule-updates) · **Dependencies:** None.

### GK-B047

**Qualify stash apply and pop with index and untracked conflicts** · Qualification · P2 · score 21 (impact 4, frequency 3, evidence 2, unblock 1; effort 2/3)

Clear-all and selected-save coverage does not settle mixed index and untracked conflict handling during apply/pop.

**Acceptance:** Verify failed pop retains the stash, honest status is shown for partial application, and reviewed success restores the expected index and worktree scopes.

**Evidence:** [Packaged stash restore conflicts and untracked obstructions](linux-acceptance.md#stash-restore-conflicts-and-untracked-obstructions) · **Dependencies:** None.

### GK-B048

**Qualify unavailable OpenPGP and X.509 signers on commit and tag** · Qualification · P2 · score 21 (impact 4, frequency 3, evidence 2, unblock 1; effort 2/3)

Signing success and unavailable SSH key already have evidence; equivalent non-SSH failure handling remains separate.

**Acceptance:** Reject or cancel using unavailable OpenPGP/X.509 credentials; preserve refs, commit draft and staged state, and require explicit retry with the intended signer.

**Evidence:** [Packaged unavailable OpenPGP and X.509 identities](linux-acceptance.md#unavailable-openpgp-and-x509-identities) · **Dependencies:** None.

### GK-B049

**Record exact archive identity for the Windows-pinned WSLg launcher** · Qualification · P2 · score 21 (impact 3, frequency 4, evidence 3, unblock 1; effort 2/3)

**Verified:** The user launched from the existing pin into DEV and confirmed keyboard, pointer and window behavior. Windows and Linux hashes matched the retained local build and its installed payload. See [the exact archive record](linux-acceptance.md#manual-windows-taskbar-pin-check).

**Acceptance:** Using a noninterrupting approved setup, verify the pinned launch path, distro and installed executable/package identity, and receive trusted keyboard and pointer input.

**Evidence:** [ROADMAP.md](../ROADMAP.md#near-term-priorities) · **Dependencies:** None.

### GK-B050

**Verify sparse selection per linked worktree without touching excluded edits** · Qualification · P2 · score 21 (impact 4, frequency 3, evidence 2, unblock 1; effort 2/3)

Sparse checkout and worktree management are implemented; their combined configuration and exclusion behavior needs a focused case.

**Acceptance:** Change the reviewed cone in one owned linked checkout; check sibling patterns, excluded dirty files and staged index entries remain unchanged.

**Evidence:** [Packaged cone selection in a linked checkout](linux-acceptance.md#cone-selection-in-a-linked-checkout) · **Dependencies:** None.

### GK-B051

**Externalize user-visible strings in startup and core Git dialogs** · Enhancement · P2 · score 21 (impact 3, frequency 4, evidence 3, unblock 1; effort 3/3)

The roadmap leaves string externalization open; startup and risky confirmations are the first useful slice.

**Acceptance:** Move startup, Changes and core Git dialog text into the supported catalog, keeping interpolation, message meaning, English defaults and screen-reader labels stable.

**Evidence:** [Renderer source catalogs and exact-package verification](message-catalog.md) · **Dependencies:** None.

### GK-B052

**Make merge comparison parent explicit in commit inspection** · Enhancement · P2 · score 20 (impact 3, frequency 4, evidence 2, unblock 1; effort 1/3)

The merge zero-file regression was fixed with first-parent diffs. The remaining opportunity is explaining that baseline and letting users compare another parent.

**Acceptance:** Show a readable default first-parent label; choosing another parent updates files, counts and patch together, and clearly distinguishes a genuinely unchanged tree.

**Evidence:** [Exact-package merge-parent inspection](linux-acceptance.md#merge-parent-inspection-against-stock-git) · **Dependencies:** None.

### GK-B053

**Qualify persisted graph filters across worktree visits** · Qualification · P2 · score 20 (impact 3, frequency 4, evidence 2, unblock 1; effort 1/3)

Reference hide/solo combinations and preference ownership across linked checkouts are not fully qualified.

**Acceptance:** Verify local and remote refs with colliding names, saved filters and two worktrees; a retired or unrelated checkout may not change current visibility.

**Evidence:** [Exact-package graph filters across linked worktrees](linux-acceptance.md#graph-filters-between-linked-worktrees) · **Dependencies:** None.

### GK-B054

**Verify combined history search filters across pages** · Qualification · P2 · score 20 (impact 3, frequency 4, evidence 2, unblock 1; effort 1/3)

Packaged search exists but complete combinations and page boundaries are not established.

**Acceptance:** Use a deterministic Git oracle for message, author, date and ref/path intersections, then check zero matches, multiple pages and cancel or replace behavior.

**Evidence:** [Exact-package combined history search oracle](linux-acceptance.md#combined-history-filters-across-pinned-pages) · **Dependencies:** None.

### GK-B055

**Baseline large-history search responsiveness while results stream** · Investigation · P2 · score 20 (impact 3, frequency 4, evidence 2, unblock 1; effort 2/3)

Correct history filters do not establish that typing and navigation stay responsive in a large fixture.

**Acceptance:** Use trusted input with a bounded 100k fixture and record input feedback, first page, completion and cancellation separately; do not treat no-result search as fast success.

**Evidence:** [100,000-commit packaged search baseline](performance-benchmarks.md#repository-history-search-on-a-100000-commit-fixture) · **Dependencies:** None.

### GK-B056

**Measure stage and unstage feedback when Changed Files spans virtual pages** · Investigation · P2 · score 20 (impact 3, frequency 4, evidence 2, unblock 1; effort 2/3)

The current warm stage test scopes to one file; bulk and offscreen behavior can be different.

**Acceptance:** On a paged dirty fixture, capture trusted action, visible feedback and verified Git result separately for single and reviewed bulk stage/unstage.

**Evidence:** [Packaged stage and unstage baseline across paged Changed Files](performance-benchmarks.md#stage-and-unstage-across-paged-changed-files) · **Dependencies:** None.

### GK-B057

**Qualify alias and recent-entry persistence after a checkout moves** · Qualification · P2 · score 20 (impact 3, frequency 4, evidence 2, unblock 1; effort 2/3)

Recent repository entries and saved paths can diverge; canonicalization needs behavior evidence across restart.

**Acceptance:** Move an owned checkout and locate it; verify alias preservation, canonical path reconciliation and no resurrection of the retired path elsewhere.

**Evidence:** [git-feature-parity.md · G02](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L253) · **Dependencies:** None.

**Qualification:** [Exact Debian archive: Locate and restart](linux-acceptance.md#focused-relocation-of-unavailable-saved-paths).

### GK-B058

**Qualify offline history and diff when promised blobs are missing** · Qualification · P2 · score 20 (impact 3, frequency 4, evidence 2, unblock 1; effort 2/3)

Partial-clone support must distinguish promised content from nonexistent files, without unexpectedly triggering network I/O.

**Acceptance:** Use an owned partial clone offline; verify bounded history remains usable, missing blobs get distinct messaging, and only explicit eligible fetch retrieves content.

**Evidence:** [history-investigation.md](history-investigation.md#comparisons-and-limits) · **Dependencies:** None.

**Qualification:** [Exact Debian archive: offline history and diff, then explicit reviewed download](linux-acceptance.md#offline-partial-clone-diff-diagnosis).

### GK-B059

**Verify graph, inspector and dialogs at compact and high-zoom layouts** · Qualification · P2 · score 20 (impact 3, frequency 4, evidence 2, unblock 1; effort 2/3)

Layout audits and zoom subscriptions do not guarantee critical controls stay reachable in current packages.

**Acceptance:** Exercise compact and high-zoom owned desktops with long labels and side-by-side diff; verify keyboard reach, no obscured confirmation, and readable graph/ref distinctions.

**Evidence:** [git-feature-parity.md · U03](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L451) · **Dependencies:** None.

**Qualification:** [Exact Debian archive: measured diff pane, native zoom and confirmation](linux-acceptance.md#compact-high-zoom-diff-toolbar-diagnosis).

### GK-B060

**Browse GitLab merge requests in the selected project and account** · Enhancement · P2 · score 20 (impact 3, frequency 3, evidence 3, unblock 2; effort 3/3)

GitLab catalogue and fork support do not supply in-app merge request listing and inspection.

**Acceptance:** List and page merge requests with exact project/instance identity; open status and description read-only, with explicit denied or missing-account outcomes.

**Evidence:** [git-feature-parity.md · H03](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L422) · **Dependencies:** None.

**Qualification:** [Exact Debian archive: project-scoped GitLab merge requests](linux-acceptance.md#packaged-gitlab-merge-request-browsing).

### GK-B061

**Establish signed Windows installer and native acceptance gates** · Qualification · P2 · score 20 (impact 3, frequency 3, evidence 3, unblock 2; effort 3/3)

Windows is a distinct product surface; Windows-pinned WSLg and Linux coverage do not qualify a Windows installer.

**Acceptance:** Define supported Windows versions, verify signing and exact installer identity, and exercise an owned native open, stage and uninstall workflow before release.

**Evidence:** [ROADMAP.md](../ROADMAP.md#stable-multiplatform-release) · **Dependencies:** None.

**Gate draft:** [Windows installer qualification](windows-installer-qualification.md). No signed installer has been qualified.

### GK-B062

**Distinguish revealing present files from opening historical file content** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 1/3)

File History copy and history-source navigation exist; reveal/open cases remain incomplete.

**Acceptance:** Only reveal an existing eligible working path; historical content opens read-only with explicit revision/path, and deleted non-current paths cannot silently resolve elsewhere.

**Evidence:** [git-feature-parity.md · G09](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L260) · **Dependencies:** None.

**Packaged verification:** [Working-file reveal and historical preview](linux-acceptance.md#working-file-reveal-and-historical-preview). Windows and macOS native selection were not verified.

### GK-B063

**Offer repository pull-request templates in creation review** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 1/3)

Reviewed PR creation exists; supported repository templates are not integrated.

**Acceptance:** Show available templates from the intended repo/ref, preserve user edits on template changes, and submit only the explicitly reviewed description.

**Evidence:** [git-feature-parity.md · H04](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L423) · **Dependencies:** None.

**Packaged verification:** [GitHub pull-request templates in creation review](linux-acceptance.md#github-pull-request-templates-in-creation-review).

### GK-B064

**Add paged GitHub pull-request filters for author and branch** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 2/3)

State paging exists; text/person/branch combinations and exclusion semantics are incomplete.

**Acceptance:** Support exact documented author and branch filters across pages, cancel stale queries, and retain account, repository and selected state scope.

**Evidence:** [git-feature-parity.md · H03](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L422) · **Dependencies:** None.

**Packaged verification:** [Paged GitHub pull-request filters](linux-acceptance.md#paged-github-pull-request-filters).

### GK-B065

**Attach a reviewed GitLab fork remote after verifying ancestry** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 2/3)

GitLab fork creation exists, but verified ancestry and reviewed local remote attachment remain open.

**Acceptance:** Verify source and owned fork within the selected instance, review fetch/push URLs, and add or change only the explicitly chosen remote.

**Evidence:** [git-feature-parity.md · H02](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L421) · **Dependencies:** None.

**Packaged verification:** [Reviewed GitLab fork remote attachment](linux-acceptance.md#reviewed-gitlab-fork-remote-attachment).

### GK-B066

**Bulk-select clone candidates from a hosted catalogue** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 2/3)

Pasted-source batch clone exists; selecting multiple reviewed catalogue entries is a distinct workflow.

**Acceptance:** Queue multiple entries from one selected provider account with visible destinations and per-item outcomes; duplicates and collisions must not overwrite checkouts.

**Evidence:** [git-feature-parity.md · W11](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L443) · **Dependencies:** None.

**Packaged verification:** [Clone batch from a hosted catalogue](linux-acceptance.md#clone-batch-from-a-hosted-catalogue).

### GK-B067

**Create a reviewed local branch from a GitHub issue** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 2/3)

GitHub issue listing does not preserve issue context through branch creation.

**Acceptance:** Offer an editable branch name with exact issue context, selected base and checkout scope; create locally only after confirmation with no remote write.

**Evidence:** [git-feature-parity.md · H10](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L429) · **Dependencies:** None.

**Packaged verification:** [Reviewed local branch from a GitHub issue](linux-acceptance.md#reviewed-local-branch-from-a-github-issue).

### GK-B068

**Explain Git LFS object availability and actionability in file details** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 2/3)

The expanded diagnostics roadmap is open; a pointer alone cannot distinguish absent object, unavailable tool and access failure.

**Acceptance:** For an eligible LFS pointer distinguish local availability, missing Git LFS and denied remote access without surprise downloads; provide reviewed recovery where supported.

**Evidence:** [ROADMAP.md](../ROADMAP.md#full-power-suite) · **Dependencies:** None.

**Packaged verification:** [LFS availability in file details](linux-acceptance.md#lfs-availability-in-file-details).

### GK-B069

**Export and preview-import a portable workspace layout** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 2/3)

Saved local workspaces exist; sharing a layout without leaking absolute user paths or credentials needs a bounded independent workflow.

**Acceptance:** Export only reviewed portable identifiers and options; import with explicit path mapping and duplicate handling, and never open or clone automatically.

**Evidence:** [git-feature-parity.md · W01](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L438) · **Dependencies:** None.

**Packaged verification:** [Portable workspace layout](linux-acceptance.md#portable-workspace-layout).

### GK-B070

**Inspect bounded GitHub Actions job logs in the app** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 2/3)

Attempt, job and step summaries and browser links exist; embedded bounded log viewing is missing.

**Acceptance:** Read authorized logs for the exact run attempt and job, distinguish unavailable or expired logs, and retain the existing safe browser handoff.

**Evidence:** [git-feature-parity.md · H12](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L431) · **Dependencies:** None.

**Packaged verification:** [GitHub Actions job log preview](linux-acceptance.md#github-actions-job-log-preview).

### GK-B071

**Measure reproducibility of two clean Debian package builds** · Investigation · P2 · score 19 (impact 3, frequency 3, evidence 2, unblock 2; effort 2/3)

Version equality does not imply byte equality; separate input changes from timestamps and build variation.

**Acceptance:** Build twice from the same commit, pinned dependencies and clean environments; compare artifact sections, report reproducibility limits, and document any nondeterministic inputs.

**Evidence:** [build-time-benchmark.md](build-time-benchmark.md) · **Dependencies:** None.

**Measured:** Two validated clean archives of the same revision differed in timestamps and executable bytes despite matching build-input fingerprints. Both executables contained their own absolute Cargo cache paths. See [the retained measured result and repeatable protocol](build-time-benchmark.md#debian-archive-reproducibility).

### GK-B072

**Preview locally available LFS images without fetching** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 2/3)

Current image preview support does not establish rendering actual eligible LFS object bytes rather than the pointer.

**Acceptance:** Render bounded local LFS images only when the object matches pointer metadata; prove absent or oversized objects do not perform network reads.

**Evidence:** [git-feature-parity.md · G08](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L259) · **Dependencies:** [GK-B068](#gk-b068).

**Verified:** The Content view now decodes only size-bounded local LFS bytes whose SHA-256 matches the pointer. The packaged Linux WebKit test covers valid, missing, corrupt and oversized objects and checks that there are no requests to the configured endpoint or writes to repository state. See [Linux acceptance](linux-acceptance.md) (`lfs-image-preview`).

### GK-B073

**Preview repository-local versus global identity changes explicitly** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 2/3)

Named commit templates do not cover the full choice of identity configuration scope.

**Acceptance:** Show effective identity, origin and exact proposed scope; apply only after confirmation, refuse stale scope, and verify unrelated repositories and credentials do not change.

**Evidence:** [git-feature-parity.md · W03](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L440) · **Dependencies:** None.

**Verified:** Workspace Center previews the exact Git identity destination, current value origins, and proposed values before an explicitly scoped write. The packaged Linux suite verifies local/global routing, rejection after an intervening config edit, and preservation of unrelated repository configs, credentials and history. See [Linux acceptance](linux-acceptance.md#scoped-git-identity).

### GK-B074

**Qualify hosted Git LFS transfers over private HTTPS and SSH** · Qualification · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 2/3)

Local locking and transport fixtures do not establish hosted private object transfers.

**Acceptance:** Use an owned LFS remote to fetch and push exact object hashes via the documented supported transports; verify cancellation, auth boundaries and unchanged unrelated objects.

**Evidence:** [git-feature-parity.md · G22](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L273) · **Dependencies:** [GK-B014](#gk-b014), [GK-B013](#gk-b013).

### GK-B075

**Qualify LFS prune with unavailable remote verification** · Qualification · P2 · score 19 (impact 4, frequency 2, evidence 2, unblock 1; effort 2/3)

Prune tests need a separate case for inaccessible retention verification and unpushed objects.

**Acceptance:** Block remote confirmation in an owned fixture and verify prune refuses or explicitly preserves uncertain objects, reports the reason, and leaves required hashes present.

**Evidence:** [git-feature-parity.md · G22](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L273) · **Dependencies:** None.

**Verified:** With remote verification configured, packaged Git LFS prune now reports that remote copies could not be verified and leaves every local object intact. The successful control removes only the verified historical object, preserving unpushed and current objects. See [Linux acceptance](linux-acceptance.md#git-lfs-retention-verification-unavailable).

### GK-B076

**Request GitHub reviewers with explicit account and repository scope** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 2/3)

Reviewer metadata is a distinct gap from creating a description or drafting a PR.

**Acceptance:** List eligible users or teams for the selected repository, review the exact requested set, and reconcile partial or denied requests without blind resubmission.

**Evidence:** [git-feature-parity.md · H04](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L423) · **Dependencies:** None.

**Verified:** The reviewed GitHub submission uses eligible users and teams scoped to the current account and repository, then reconciles the exact requested set without retrying. Packaged tests against an owned provider cover partial and denied requests, both without changing local Git state. See [Linux acceptance](linux-acceptance.md#github-reviewer-requests).

### GK-B077

**Show the exact commit list for a GitHub pull-request revision** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 2/3)

Text file inspection exists, but full revision and commit context remains incomplete.

**Acceptance:** Page commits for the selected PR revision, distinguish stale or force-pushed HEAD, and link each commit to matching details without showing another revision's data.

**Verification:** Core and WebKit checks plus packaged `hosted-pull-commits` cover cursor navigation, the exact commit URL and stale-head rejection against owned fixtures.

**Evidence:** [git-feature-parity.md · H05](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L424) · **Dependencies:** None.

### GK-B078

**Verify retained benchmark receipts can be replayed independently** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 2, unblock 2; effort 2/3)

Qualification depends on exact archives, source and raw reports, not transient build caches.

**Acceptance:** Provide a dry-run verification for required digests, fixture identity, paths and comparison inputs; prove an independent replay gives the same verdict and rejects missing evidence.

**Evidence:** [linux-acceptance.md](linux-acceptance.md#startup-and-ordinary-interaction-limits) · **Dependencies:** None.

**Verified:** A checksum-pinned copy of the retained WSLg qualification reproduced the exact gate verdict from the raw reports and both reviewed archives. Removing a required trace was refused before comparison. See [retained benchmark replay](performance-benchmarks.md#replay-retained-native-benchmark-evidence-without-launching-the-app).

### GK-B079

**Show opt-in hosted review status in Workspace Center** · Enhancement · P2 · score 19 (impact 3, frequency 3, evidence 3, unblock 1; effort 3/3)

[Hosted summaries](linux-acceptance.md#workspace-hosted-summaries) are opt-in and separate from local overview refresh.

**Acceptance:** Resolve reviews only for selected repositories and accounts, cap concurrent requests, and preserve a usable local overview when providers are unavailable.

**Evidence:** [git-feature-parity.md · W02](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L439) · **Dependencies:** None.

### GK-B080

**Qualify reduced-motion preferences for transition and progress states** · Qualification · P3 · score 18 (impact 3, frequency 3, evidence 2, unblock 1; effort 1/3)

[Paired GTK checks](linux-acceptance.md#gtk-reduced-motion-and-keyboard-refresh) verify progress, selection and keyboard focus with and without animation.

**Acceptance:** Enable the OS reduced-motion preference and verify transitions are minimized, work still signals progress, and selection/focus behavior does not change.

**Evidence:** [git-feature-parity.md · U03](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L451) · **Dependencies:** None.

### GK-B081

**Qualify terminal profile persistence and checkout intent after restart** · Qualification · P3 · score 18 (impact 3, frequency 3, evidence 2, unblock 1; effort 1/3)

Explicit configured tool launch exists; restart storage and profile selection need coverage.

**Acceptance:** Restart with two owned repositories and named terminal profiles; verify the selected profile, correct working directory, and safe refusal for a missing program.

**Verified:** Packaged `terminal-profile-restart` passed two process restarts, checkout-specific launches, missing-program refusal and explicit retry.

**Evidence:** [git-feature-parity.md · W05](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L442) · **Dependencies:** None.

### GK-B082

**Verify integrity results distinguish missing promised content from corruption** · Qualification · P3 · score 18 (impact 3, frequency 3, evidence 2, unblock 1; effort 1/3)

Corrupt loose objects have packaged evidence; promised objects in partial clones are a different state.

**Acceptance:** Compare expected missing objects with genuine corruption and cancellation in real Git fixtures. The result must not mislabel either state or change repository contents.

**Verified:** Packaged `integrity-ui` distinguished the offline promisor scope refusal from actual loose-object damage and cancellation, without fetching or repairing objects.

**Evidence:** [git-feature-parity.md · G27](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L278) · **Dependencies:** None.

### GK-B083

**Open the exact submodule commit range from a gitlink change** · Enhancement · P3 · score 18 (impact 3, frequency 3, evidence 2, unblock 1; effort 2/3)

[Local gitlink ranges](linux-acceptance.md#local-gitlink-range) are read-only and independent of sync and update.

**Acceptance:** Show old/new gitlink IDs and an exact local range if both objects exist; surface missing objects without moving or fetching the nested checkout.

**Evidence:** [git-feature-parity.md · G21](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L272) · **Dependencies:** None.

### GK-B084

**Qualify external diff handoff from a historical rename** · Qualification · P3 · score 18 (impact 3, frequency 3, evidence 2, unblock 1; effort 2/3)

Existing external tool tests cover multiple file actions, but historical rename scope deserves its own exact byte check.

**Acceptance:** Use an owned tool to capture both snapshots and literal paths; verify exact old/new blobs, read-only separation and cleanup after cancellation.

**Verified:** Packaged `historical-rename-diff` passed pre-launch cancellation, exact blob and path checks, and reviewed cleanup after stopping the owned tool.

**Evidence:** [git-feature-parity.md · W05](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L442) · **Dependencies:** None.

### GK-B085

**Qualify incremental bundle interoperability with standalone Git** · Qualification · P3 · score 18 (impact 3, frequency 3, evidence 2, unblock 1; effort 2/3)

The packaged incremental bundle suite passed with Git 2.39.5 and 2.56.1 in both roles. See [cross-version exchange](linux-acceptance.md#cross-version-incremental-bundle-exchange).

**Acceptance:** Export and import incremental bundles with independently invoked Git at supported baselines; check exact prerequisite and tip handling, including readable refusal when prerequisites are absent.

**Evidence:** [git-feature-parity.md · G26](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L277) · **Dependencies:** None.

### GK-B086

**Qualify live GitHub review decisions and checks across head changes** · Qualification · P3 · score 18 (impact 3, frequency 3, evidence 2, unblock 1; effort 2/3)

Controlled provider evidence does not establish live status reads and exact commit binding.

**Acceptance:** On an owned GitHub test repo change PR HEAD and rerun checks; never show previous approval or status as current without explicit historical labeling.

**Evidence:** [git-feature-parity.md · H06](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L425) · **Dependencies:** None.

### GK-B087

**Qualify shallow deepen cancellation and retry against one selected remote** · Qualification · P3 · score 18 (impact 3, frequency 3, evidence 2, unblock 1; effort 2/3)

[Packaged cancellation and retry](linux-acceptance.md#cancel-and-retry-a-shallow-deepen) passed against two Git versions with a held local transport.

**Acceptance:** Cancel a held deepen against an owned remote and verify refs, shallow metadata and dirty state; a reviewed retry must not fetch unrelated remotes.

**Evidence:** [git-feature-parity.md · G13](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L264) · **Dependencies:** None.

### GK-B088

**Specify a bounded read-only SVG diff preview** · Investigation · P3 · score 18 (impact 3, frequency 3, evidence 2, unblock 1; effort 2/3)

[Static SVG previews and explicit fallback](linux-acceptance.md#static-svg-content-comparisons) were checked on the packaged WebKitGTK renderer.

**Acceptance:** Demonstrate conservative rendering or explicit unsupported fallback with bounded bytes and dimensions, no script execution or network reads, and unchanged file data.

**Evidence:** [git-feature-parity.md · G08](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L259) · **Dependencies:** None.

### GK-B089

**Verify provider-specific SSO and rate-limit recovery guidance** · Qualification · P3 · score 18 (impact 3, frequency 3, evidence 2, unblock 1; effort 2/3)

[Controlled provider recovery](linux-acceptance.md#account-scoped-provider-recovery) distinguishes SSO and rate limits and verifies GitLab connection-local retry timing.

**Acceptance:** Use authorized controlled responses for SSO-required and rate limit cases; show distinct guidance, honor retry timing, and isolate unrelated accounts.

**Evidence:** [git-feature-parity.md · H13](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L432) · **Dependencies:** None.

### GK-B090

**Verify uninstall preserves user Git and explicit reinstallation boundaries** · Qualification · P3 · score 18 (impact 3, frequency 3, evidence 2, unblock 1; effort 2/3)

[Published 0.2.0 removal and reinstallation](linux-acceptance.md#uninstall-and-reinstall-boundaries) passed on Debian 12 and Ubuntu 24.04 with package documentation enabled.

**Acceptance:** Install then remove the exact release in a disposable desktop; verify system integration is removed, user repos are untouched, and reinstall behavior is documented.

**Evidence:** [git-feature-parity.md · U06](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L454) · **Dependencies:** None.

### GK-B091

**Establish notarized macOS package acceptance gates** · Qualification · P3 · score 18 (impact 3, frequency 2, evidence 3, unblock 2; effort 3/3)

Linux qualification does not establish macOS packaging, architecture or OS behavior.

**Acceptance:** Verify exact signed/notarized Intel and Apple Silicon packages, Gatekeeper launch and a real owned Git workflow on supported macOS versions.

**Evidence:** [ROADMAP.md](../ROADMAP.md#stable-multiplatform-release) · **Dependencies:** None.

### GK-B092

**Qualify experimental AppImage for distribution** · Qualification · P3 · score 18 (impact 3, frequency 2, evidence 3, unblock 2; effort 3/3)

An experimental build opened offline, but it does not yet have artifact-level distribution and runtime evidence.

**Acceptance:** Verify notice and SBOM coverage, signatures and checksums, clean launch, core file/repo flows and distribution-specific runtime prerequisites before publication.

**Evidence:** [ROADMAP.md](../ROADMAP.md#stable-multiplatform-release) · **Dependencies:** [GK-B004](#gk-b004).

### GK-B093

**Qualify installed RPM on an owned supported desktop** · Qualification · P3 · score 18 (impact 3, frequency 2, evidence 3, unblock 2; effort 3/3)

A local RPM build is not installed release acceptance.

**Acceptance:** On a declared supported RPM-based desktop, verify exact archive identity, dependencies, launcher, one owned Git workflow, upgrade and removal before release.

**Evidence:** [ROADMAP.md](../ROADMAP.md#stable-multiplatform-release) · **Dependencies:** [GK-B004](#gk-b004).

### GK-B094

**Close and reopen a GitHub pull request after explicit review** · Enhancement · P3 · score 17 (impact 3, frequency 2, evidence 3, unblock 1; effort 2/3)

GitHub close and reopen use separate one-shot reviews. See [offline packaged coverage](linux-acceptance.md#github-pull-request-close-and-reopen).

**Acceptance:** Pin the account, PR and reviewed state, require an explicit action, and reconcile denied or uncertain results without assuming success.

**Evidence:** [git-feature-parity.md · H08](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L427) · **Dependencies:** None.

### GK-B095

**Offer separately reviewed source branch cleanup after a merged PR** · Enhancement · P3 · score 17 (impact 3, frequency 2, evidence 3, unblock 1; effort 2/3)

Closing or merging never deletes a branch. [Separate source cleanup](linux-acceptance.md#merged-source-branch-cleanup) targets only the reviewed remote ref at the inspected tip.

**Acceptance:** Verify merge state and exact reviewed ref/repository before offering cleanup; refuse moved refs and unrelated forks and never delete as a merge side effect.

**Evidence:** [git-feature-parity.md · H08](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L427) · **Dependencies:** None.

### GK-B096

**Send a reviewed GitLab merge-request comment** · Enhancement · P3 · score 17 (impact 3, frequency 2, evidence 3, unblock 1; effort 2/3)

GitLab comments require a separate opt-in connection and an explicit, one-use review. See [owned HTTPS coverage](linux-acceptance.md#reviewed-gitlab-comments).

**Acceptance:** Review body, MR target and account before dispatch; verify successful and uncertain outcomes in an owned provider fixture without duplicate comments.

**Evidence:** [git-feature-parity.md · H07](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L426) · **Dependencies:** [GK-B060](#gk-b060).

### GK-B097

**Qualify safe Windows working-file edit and save** · Enhancement · P3 · score 17 (impact 3, frequency 2, evidence 3, unblock 1; effort 3/3)

Windows working-file editing is unsupported; preview coverage alone is insufficient.

**Acceptance:** Design and test safe exact-path save under reparse-point, lock and external-write conditions; preserve index and unrelated bytes, with safe refusal where unsupported.

**Evidence:** [git-feature-parity.md · G29](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L280) · **Dependencies:** [GK-B061](#gk-b061).

### GK-B098

**Verify cover-letter capability fallback across Git versions** · Qualification · P3 · score 16 (impact 3, frequency 2, evidence 2, unblock 1; effort 1/3)

[Packaged cover-letter qualification](linux-acceptance.md#mail-cover-letter-git-version-boundary) verified the Git 2.43 gate with Git 2.39.5 and 2.56.1.

**Acceptance:** Exercise the supported and unsupported Git versions with a reviewed series; confirm correct fallback guidance, no partial output on refusal, and preserved exact series text.

**Evidence:** [git-feature-parity.md](git-feature-parity.md#git-command-coverage-and-runtime-limits) · **Dependencies:** None.

### GK-B099

**Specify read-only discovery for stacked review requests** · Investigation · P3 · score 15 (impact 2, frequency 2, evidence 3, unblock 2; effort 1/3)

[Offline discovery and examples](specifications/review-dependencies.md) distinguish declared membership and blockers from ambiguous branch topology.

**Acceptance:** Use documented provider behavior and controlled examples to define supported dependency signals, ambiguity and cycles; prototype read-only and avoid invented links.

**Evidence:** [git-feature-parity.md · H09](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L428) · **Dependencies:** None.

### GK-B100

**Review and edit a GitHub issue title or body in-app** · Enhancement · P3 · score 14 (impact 2, frequency 2, evidence 3, unblock 1; effort 1/3)

See [reviewed issue editing](linux-acceptance.md#reviewed-github-issue-edits) for conflict handling and the remaining non-atomic provider window.

**Acceptance:** Bind a draft to the exact repo, issue and account; handle concurrent changes without overwriting unreviewed content or switching targets.

**Evidence:** [git-feature-parity.md · H10](https://github.com/Git-Khronos/Git-Khronos/blob/9408d04f69b6a0e2bb35598da32cad5000993d73/docs/git-feature-parity.md#L429) · **Dependencies:** None.
