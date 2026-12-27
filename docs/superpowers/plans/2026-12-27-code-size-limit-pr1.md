# Code size limit and unused files (PR 1 of 7) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** CI stops source files from growing past a limit, and ten unused frontend files are removed.

**Architecture:** One standard-library Python script reads a JSON baseline of today's oversized files and checks every source file against it. A step in the required `frontend` CI job runs it.

**Tech Stack:** Python 3 standard library, `unittest`, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-27-code-size-and-studio-split-design.md` (PRs 2–7 get their own plans, each written against the master of that day).

## Global Constraints

- Limit for a file not in the baseline: 800 lines. A baseline file: at most its recorded number.
- Checked: `backend/app/**/*.py`, `frontend/src/**/*.ts`, `frontend/src/**/*.tsx`. Not checked: tests (`__tests__/`, `*.test.ts`, `*.test.tsx`), `frontend/src/i18n/locales/`, `*.d.ts`.
- No new dependency. No behaviour, text or look of the app changes.
- Never commit `docs/handoff/*` or `docs/partners/*`; stage named files only.
- Do not merge: the owner decides.

## Review Focus

1. A baseline file was deleted or renamed: the check fails and says to remove the entry, no traceback.
2. A file without a trailing newline: its last line is counted.
3. A file with non-UTF-8 bytes: counted, no crash.
4. The script is run from another directory: same result.
5. `--update` on a file that grew: the number is not raised, and the check still fails.

---

### Task 1: The size check

**Files:**
- Create: `scripts/check_file_size.py`, `scripts/file_size_baseline.json`
- Modify: `.github/workflows/ci.yml` (`frontend` job, right after checkout)
- Test: `scripts/tests/test_check_file_size.py`

**Interfaces (produces):**
- `LIMIT = 800`, `SLACK = 100`
- `count_lines(path: Path) -> int` — works on bytes
- `source_files(root: Path) -> dict[str, int]` — repo-relative POSIX path to line count
- `check(sizes: dict[str, int], baseline: dict[str, int]) -> list[str]` — one message per problem, empty when clean
- `lowered(sizes, baseline) -> dict[str, int]` — baseline with numbers lowered to the real size, entries of missing files and of files at or under `LIMIT` dropped; never raises or adds
- CLI: `python3 scripts/check_file_size.py [--update]`, exit 1 on any problem. Root is the script's parent's parent, not the cwd.

- [ ] **Step 1: Write the failing tests** (`unittest`, temp directories for the file cases)

```python
def test_clean():                assert check({"a.ts": 800, "b.py": 1200}, {"b.py": 1200}) == []
def test_new_file_too_big():     # one message, contains "a.ts", "801", "800"
def test_baseline_file_grew():   # check({"b.py": 1201}, {"b.py": 1200}): contains "b.py", "1201", "1200"
def test_slack_edges():          # size 1100 with baseline 1200 is clean; 1099 fails and names 1099
def test_shrunk_under_limit():   # check({"b.py": 800}, {"b.py": 850}): says to remove the entry
def test_missing_file():         # check({}, {"gone.ts": 900}): says to remove the entry
def test_lowered():              assert lowered({"a": 900, "b": 1300, "c": 700}, {"a": 950, "b": 1200, "c": 820, "d": 900}) == {"a": 900, "b": 1200}
def test_count_lines():          # b"a\nb\n" is 2, b"a\nb" is 2, b"" is 0, b"\xff\n" is 1
def test_source_files_skips():   # x.test.ts, __tests__/x.ts, i18n/locales/x.ts, x.d.ts are absent; x.tsx and backend/app/x.py are present
def test_runs_from_other_cwd():  # subprocess with cwd=temp dir exits 0 on the real repo
```

- [ ] **Step 2:** Run `python3 -m unittest discover -s scripts/tests -v`. Expected: import error for `check_file_size`.
- [ ] **Step 3: Implement the script.** Every growth message ends with the way out: move code into another file, or raise the number in `scripts/file_size_baseline.json` and give the reason in the PR. The shrink message names `--update`.
- [ ] **Step 4: Create the baseline** from every checked file over 800 lines, keys sorted, 2-space indent. Expected on master `2dc1d4a2c`: 21 entries, `frontend/src/pages/studio/ThreeDPage.tsx` at 1757.
- [ ] **Step 5:** Run the tests and `python3 scripts/check_file_size.py`. Expected: all pass, exit 0. Then append a line to `ThreeDPage.tsx`, see exit 1 with the message, and undo that line.
- [ ] **Step 6: Add the CI step** `File size limit` to the `frontend` job: `python3 -m unittest discover -s scripts/tests && python3 scripts/check_file_size.py`.
- [ ] **Step 7: Commit** the four files with the spec and this plan.

### Task 2: Remove unused files

**Files (delete, all under `frontend/src/`):** `pages/auth/LoginBackground.tsx`, `components/ui/Chip.tsx`, `components/ui/Skeleton.tsx`, `components/ui/TopDrawer.tsx`, `components/ui/IconButton.tsx`, `components/layout/PageHeader.tsx`, `components/branding/Logo.tsx`, `features/studio/ToolCluster.tsx`, `pages/studio/three-d/ServiceFeatureBoxes.tsx`, `lib/tapThrough.ts` with `lib/__tests__/tapThrough.test.ts`.

- [ ] **Step 1: Verify each one.** `git grep` its path and its exported names (static import, `import(`, `vi.mock`, barrel files). `Chip` in `ScanReviewSheet.tsx` is expected to be that file's own component: confirm. Read `git log` for each: a file kept for work not yet wired in stays, and the PR says so.
- [ ] **Step 2: Delete** the confirmed files and any test that covers only them. A file that turns out to be used stays.
- [ ] **Step 3: Verify:** in `frontend`, `npx tsc --noEmit`, `npm run build` and `npx vitest run` all pass. Restore `vite.config.js`, `vite.config.d.ts` and the `tsbuildinfo` files if they changed.
- [ ] **Step 4: Commit**, push, open the PR and wait for green backend, frontend and e2e.
