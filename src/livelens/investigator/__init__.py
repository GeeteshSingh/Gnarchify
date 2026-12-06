"""Deterministic investigator and scripted-incident harness (V3).

No LLM is used anywhere in this package. The investigator is a rule engine over the read-only MCP
tools, and the harness runs it against injected, ground-truth incidents. The interface is kept
separate from the implementation so a model-backed investigator could be added later behind the
same `Investigator` contract, but nothing here needs credentials and CI never uses a model.
"""
