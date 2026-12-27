"""Tests for scripts/check_file_size.py. Run: python3 -m unittest discover -s scripts/tests"""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "check_file_size.py"
sys.path.insert(0, str(SCRIPT.parent))

from check_file_size import check, count_lines, lowered, source_files  # noqa: E402


class CheckTest(unittest.TestCase):
    def one(self, sizes, baseline, *expected):
        problems = check(sizes, baseline)
        self.assertEqual(len(problems), 1, problems)
        for text in expected:
            self.assertIn(text, problems[0])

    def test_clean(self):
        self.assertEqual(check({"a.ts": 800, "b.py": 1200}, {"b.py": 1200}), [])

    def test_new_file_too_big(self):
        self.one({"a.ts": 801}, {}, "a.ts", "801", "800", "file_size_baseline.json")

    def test_baseline_file_grew(self):
        self.one({"b.py": 1201}, {"b.py": 1200}, "b.py", "1201", "1200", "file_size_baseline.json")

    def test_slack_edges(self):
        self.assertEqual(check({"b.py": 1100}, {"b.py": 1200}), [])
        self.one({"b.py": 1099}, {"b.py": 1200}, "b.py", "1099", "--update")

    def test_shrunk_under_limit(self):
        self.one({"b.py": 800}, {"b.py": 850}, "b.py", "remove", "--update")

    def test_missing_file(self):
        self.one({}, {"gone.ts": 900}, "gone.ts", "remove", "--update")


class LoweredTest(unittest.TestCase):
    def test_lowered(self):
        sizes = {"a": 900, "b": 1300, "c": 700, "new": 2000}
        baseline = {"a": 950, "b": 1200, "c": 820, "d": 900}
        self.assertEqual(lowered(sizes, baseline), {"a": 900, "b": 1200})


class FilesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def write(self, name, data=b"x\n"):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return path

    def test_count_lines(self):
        for data, lines in ((b"a\nb\n", 2), (b"a\nb", 2), (b"", 0), (b"\xff\n", 1)):
            with self.subTest(data=data):
                self.assertEqual(count_lines(self.write("f", data)), lines)

    def test_source_files_skips(self):
        for name in (
            "frontend/src/x.test.ts",
            "frontend/src/x.test.tsx",
            "frontend/src/__tests__/x.ts",
            "frontend/src/i18n/locales/x.ts",
            "frontend/src/x.d.ts",
            "frontend/src/x.css",
            "backend/tests/x.py",
        ):
            self.write(name)
        self.write("frontend/src/a/x.tsx", b"a\nb\n")
        self.write("frontend/src/x.ts")
        self.write("backend/app/x.py")
        self.assertEqual(
            source_files(self.root),
            {"backend/app/x.py": 1, "frontend/src/a/x.tsx": 2, "frontend/src/x.ts": 1},
        )

    def test_runs_from_other_cwd(self):
        run = subprocess.run(
            [sys.executable, str(SCRIPT)], cwd=self.root, capture_output=True, text=True
        )
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)


if __name__ == "__main__":
    unittest.main()
