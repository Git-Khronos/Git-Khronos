import unittest

import benchmark_build_time as bench


class BuildTimeEvidenceTest(unittest.TestCase):
    def test_replayed_angular_log_is_not_a_build(self):
        executed = "Application bundle generation complete.\n NX   Successfully ran target build"
        replayed = executed + "\nNx read the output from the cache instead of running the command for 1 out of 1 tasks."
        self.assertEqual(bench.classify_renderer(executed), "renderer-executed")
        self.assertEqual(bench.classify_renderer(replayed), "nx-reuse")
        with self.assertRaises(ValueError):
            bench.classify_renderer("Successfully ran target build")

    def test_package_reuse_needs_unchanged_receipt_and_final_verification(self):
        verified = "Verified Debian package:"
        built = "Recorded completed Debian package build receipt.\n" + verified
        old, new = {"checksum": "old"}, {"checksum": "new"}
        self.assertEqual(bench.classify_package(verified, old, old), "verified-reuse")
        self.assertEqual(bench.classify_package(built, new, old), "package-built")
        for log, receipt, previous in [(verified, new, old), (verified, new, None),
                                       (built, old, old), ("", old, old)]:
            with self.subTest(log=log, previous=previous), self.assertRaises(ValueError):
                bench.classify_package(log, receipt, previous)

    def test_cold_reuse_and_incremental_times_are_never_pooled(self):
        samples = [dict(case=k, commandSeconds=t) for k, t in
                   [("empty-build-cache", 100), ("unchanged", 1), ("renderer-edit", 10),
                    ("unchanged", 3), ("renderer-edit", 20)]]
        summary = bench.summarize(samples)
        self.assertEqual(summary["renderer-edit"], dict(count=2, min=10, median=15, max=20))
        self.assertEqual(summary["empty-build-cache"]["count"], 1)
        self.assertEqual(summary["unchanged"]["median"], 2)


if __name__ == "__main__":
    unittest.main()
