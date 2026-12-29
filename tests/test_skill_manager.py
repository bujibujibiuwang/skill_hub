import importlib.util
import unittest
from argparse import Namespace
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("skill_manager", ROOT / "scripts/skill-manager.py")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class SkillManagerTests(unittest.TestCase):
    def test_catalog_lists_managed_skills(self):
        self.assertEqual(MODULE.names_in_catalog(), {
            "algorithm-explanation",
            "business-algorithm-visualizer",
            "doc-zoey-guidelines",
            "frontend-slides",
            "git-commit-push",
            "karpathy-guidelines",
            "session-context-learner",
            "session-trace",
            "test-zoey-guidelines",
        })

    def test_managed_skill_has_skill_file(self):
        skill = ROOT / "skills/business-algorithm-visualizer/SKILL.md"
        self.assertTrue(skill.is_file())
        self.assertEqual(MODULE.read_frontmatter(skill)["name"], "business-algorithm-visualizer")

    def test_catalog_lists_managed_agents(self):
        self.assertEqual(MODULE.agents_in_catalog(), {"reviewer"})

    def test_managed_agent_has_agent_file(self):
        agent = ROOT / "agents/reviewer.toml"
        self.assertTrue(agent.is_file())
        self.assertIn('name = "reviewer"', agent.read_text(encoding="utf-8"))

    def test_generic_skill_has_skill_file(self):
        skill = ROOT / "skills/algorithm-explanation/SKILL.md"
        self.assertTrue(skill.is_file())
        self.assertEqual(MODULE.read_frontmatter(skill)["name"], "algorithm-explanation")

    def test_test_guideline_skill_has_skill_file(self):
        skill = ROOT / "skills/test-zoey-guidelines/SKILL.md"
        self.assertTrue(skill.is_file())
        self.assertEqual(MODULE.read_frontmatter(skill)["name"], "test-zoey-guidelines")

    def test_every_catalog_skill_has_matching_frontmatter(self):
        for name in MODULE.names_in_catalog():
            skill = ROOT / "skills" / name / "SKILL.md"
            self.assertTrue(skill.is_file(), name)
            self.assertEqual(MODULE.read_frontmatter(skill)["name"], name)

    def test_validate(self):
        self.assertEqual(MODULE.cmd_validate(Namespace()), 0)


if __name__ == "__main__":
    unittest.main()
