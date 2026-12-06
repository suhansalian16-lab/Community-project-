import json
import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCHEMES = json.loads((ROOT / "data" / "schemes.json").read_text(encoding="utf-8"))
KANNADA = json.loads((ROOT / "locales" / "kn.json").read_text(encoding="utf-8"))
HTML = (ROOT / "index.html").read_text(encoding="utf-8")
APP = (ROOT / "app.js").read_text(encoding="utf-8")
STYLES = (ROOT / "style.css").read_text(encoding="utf-8")


class SchemeDataTests(unittest.TestCase):
    def test_records_include_audience_scope_and_application_guidance_status(self):
        state_options = set(re.findall(
            r'<option(?: value="([^"]+)")? data-i18n="state\.[^"]+">([^<]+)</option>',
            HTML,
        ))
        available_states = {value or label for value, label in state_options}
        for scheme in SCHEMES:
            with self.subTest(scheme=scheme["id"]):
                self.assertIn(scheme["programType"], {"scholarship", "education-loan", "apprenticeship"})
                self.assertTrue(scheme["audience"])
                self.assertTrue(set(scheme["audience"]).issubset({"students", "apprentices"}))
                self.assertIn(scheme["coverage"]["type"], {"national", "state"})
                self.assertIsInstance(scheme["coverage"]["states"], list)
                self.assertIsInstance(scheme["applicationSteps"], list)
                if scheme["coverage"]["type"] == "national":
                    self.assertEqual(scheme["coverage"]["states"], [])
                else:
                    self.assertTrue(scheme["coverage"]["states"])
                    self.assertTrue(set(scheme["coverage"]["states"]).issubset(available_states))

    def test_unverified_records_are_marked_for_review(self):
        for scheme in SCHEMES:
            with self.subTest(scheme=scheme["id"]):
                if not scheme.get("verifiedOn") or not scheme.get("verificationSource"):
                    self.assertEqual(scheme.get("verificationStatus"), "needs-review")

    def test_missing_application_and_verification_fields_are_explicit(self):
        for scheme in SCHEMES:
            with self.subTest(scheme=scheme["id"]):
                self.assertIn("incompleteFields", scheme)
                self.assertIsInstance(scheme["incompleteFields"], list)
                if not scheme["applicationSteps"]:
                    self.assertIn("applicationSteps", scheme["incompleteFields"])
                    self.assertEqual(scheme["verificationStatus"], "needs-review")
                if not scheme.get("verifiedOn"):
                    self.assertIn("verifiedOn", scheme["incompleteFields"])
                if not scheme.get("verificationSource"):
                    self.assertIn("verificationSource", scheme["incompleteFields"])

    def test_each_scheme_detail_has_kannada_translation_or_unavailable_warning(self):
        required_fields = {
            "name", "ministry", "category", "description", "availability",
            "benefit", "eligibilityNote", "documents",
        }
        self.assertIn("modal.stepsUnavailable", KANNADA["ui"])
        self.assertIn("modal.incompleteFields", KANNADA["ui"])
        for scheme in SCHEMES:
            with self.subTest(scheme=scheme["id"]):
                translation = KANNADA["schemes"][str(scheme["id"])]
                self.assertTrue(required_fields.issubset(translation))
                self.assertEqual(len(translation["documents"]), len(scheme["documents"]))
                for field in scheme["incompleteFields"]:
                    self.assertIn("modal.incomplete." + field, KANNADA["ui"])

    def test_all_static_ui_and_matching_criteria_have_kannada_text(self):
        html_keys = set(re.findall(r'data-i18n="([^"]+)"', HTML))
        placeholder_keys = set(re.findall(r'data-i18n-placeholder="([^"]+)"', HTML))
        aria_keys = set(re.findall(r'data-i18n-aria-label="([^"]+)"', HTML))
        for key in html_keys | placeholder_keys | aria_keys:
            with self.subTest(key=key):
                self.assertIn(key, KANNADA["ui"])

        for key in ("education", "category", "gender", "income", "age", "disability", "state"):
            self.assertIn("match.criteria." + key, KANNADA["ui"])
        for key in re.findall(r"uiText\('([^']+)'", APP):
            if not key.endswith("."):
                with self.subTest(key=key):
                    self.assertIn(key, KANNADA["ui"])

    def test_profile_is_not_named_or_persisted_by_the_page(self):
        self.assertNotIn('id="name"', HTML)
        self.assertNotIn("localStorage", APP)
        self.assertNotIn("sessionStorage", APP)
        self.assertNotIn("sendBeacon", APP)
        self.assertNotIn("XMLHttpRequest", APP)
        self.assertIn('type="reset"', HTML)
        self.assertIn('id="clear-profile"', HTML)
        self.assertIn('id="profile-privacy"', HTML)
        self.assertIn('form.clearStatus', APP)

    def test_form_controls_and_modal_have_accessible_labels_and_keyboard_support(self):
        controls = re.findall(r'<(?:input|select)\b[^>]*\bid="([^"]+)"', HTML)
        labels = set(re.findall(r'<label\b[^>]*\bfor="([^"]+)"', HTML))
        self.assertTrue(set(controls).issubset(labels))
        self.assertIn('role="dialog" aria-modal="true"', HTML)
        self.assertIn('class="skip-link"', HTML)
        self.assertIn('id="form-error"', HTML)
        self.assertIn('role="alert"', HTML)
        self.assertIn("aria-invalid", APP)
        self.assertIn("formError.hidden", APP)
        self.assertIn("e.key === 'Escape'", APP)
        self.assertIn(":focus-visible", STYLES)
        self.assertIn("@media (max-width: 600px)", STYLES)

    def test_apprenticeship_is_not_mislabeled_as_a_scholarship(self):
        apprenticeship = next(scheme for scheme in SCHEMES if scheme["id"] == 15)

        self.assertEqual(apprenticeship["programType"], "apprenticeship")
        self.assertIn("apprentices", apprenticeship["audience"])


if __name__ == "__main__":
    unittest.main()
