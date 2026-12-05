# LiveLens

Adaptive real-time data engineering and AI-ready observability platform (work in progress, V1).

**Current state:** the source-classification core exists, is tested, and has published evaluation and stress results. The pipeline (broker, Bronze/Silver/Gold, API, dashboard) is not built yet. See `STATUS.md` and `docs/BACKLOG.md`.

```
python3 -m unittest discover -s tests -v
python3 scripts/evaluate_detector.py --split dev
python3 scripts/stress_detector.py
```

Start with `docs/MASTER_SPEC.md`. Read `docs/EVIDENCE.md` before quoting any number: results are on synthetic data and are labelled as such.
# Gnarchify
