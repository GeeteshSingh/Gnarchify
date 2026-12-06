"""Runs the deterministic investigator over the scripted incidents and checks the ground truth.

`run_incidents()` returns one result per incident: whether the incident type matched and whether
every injected evidence identifier was cited. Nothing is written here; callers print or store it.
"""

from livelens.investigator import incidents
from livelens.investigator.deterministic import DeterministicInvestigator, ToolClient
from livelens.mcp.backends import FixtureBackend


def run_incident(incident):
    client = ToolClient(FixtureBackend(incident["tool_data"]))
    report = DeterministicInvestigator(client).investigate()
    truth = incident["ground_truth"]
    cited = set(report.get("evidence_ids", []))
    missing = [eid for eid in truth["evidence_ids"] if eid not in cited]
    resolved = bool(report.get("resolved"))
    type_ok = report.get("incident_type") == truth["incident_type"]
    return {
        "incident_id": incident["id"],
        "expected_type": truth["incident_type"],
        "actual_type": report.get("incident_type"),
        "type_match": type_ok,
        "expected_evidence": truth["evidence_ids"],
        "cited_evidence": sorted(cited),
        "missing_evidence": missing,
        "resolved": resolved,
        "pass": resolved and type_ok and not missing,
        "report": report,
    }


def run_incidents():
    results = [run_incident(factory()) for factory in incidents.INCIDENTS]
    return {
        "investigator": "deterministic_rules",
        "uses_llm": False,
        "incident_count": len(results),
        "passed": sum(1 for result in results if result["pass"]),
        "all_passed": all(result["pass"] for result in results),
        "results": results,
    }
