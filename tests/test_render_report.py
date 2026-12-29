import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location(
    "render_report", ROOT / "skills/session-context-learner/scripts/render_report.py"
)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def empty_report():
    categories = {
        name: {"target": f"{name}.md", "overview": "暂无", "entries": []}
        for name in MODULE.CATEGORIES
    }
    return {
        "subtitle": "test",
        "generated_at": "2026-12-14T00:00:00+08:00",
        "metadata": [],
        "lead": "lead",
        "locator_note": "note",
        "summary": [],
        "categories": categories,
        "updates": [],
        "covered": "",
        "pending": [],
        "sources": [],
        "files": [],
        "limits": "",
    }


class RenderReportTests(unittest.TestCase):
    def test_categories_are_principles_then_domain(self):
        self.assertEqual(list(MODULE.CATEGORIES), ["code", "doc", "test", "domain"])
        self.assertEqual(
            [value[2] for value in MODULE.CATEGORIES.values()],
            ["原则类", "原则类", "原则类", "领域类"],
        )

    def test_render_uses_redefined_categories(self):
        html = MODULE.render(empty_report())
        self.assertIn("原则类", html)
        self.assertIn("领域类", html)
        self.assertIn('id="test"', html)
        self.assertIn('id="domain"', html)
        self.assertNotIn('id="design"', html)
        self.assertLess(html.index('id="test"'), html.index('id="domain"'))

    def test_identifiers_follow_category_prefixes(self):
        report = empty_report()
        entry = {
            "topic": "topic", "title": "title", "stage": "stage", "trigger": "trigger",
            "action": "action", "application": "application", "done": "done",
            "status": "已确认", "reason": "reason", "evidence": "evidence", "scope": "scope",
        }
        for name in ("code", "doc", "test", "domain"):
            report["categories"][name]["entries"] = [entry]
        html = MODULE.render(report)
        for identifier in ("C1", "D1", "T1", "K1"):
            self.assertIn(f'id="{identifier}"', html)


if __name__ == "__main__":
    unittest.main()
