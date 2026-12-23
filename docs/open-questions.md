# Open Questions

This file holds only product questions for the user. To-dos and facts that a real run or deployment settles (marked UNKNOWN) go in the roadmap step that checks them; technical choices are decided and recorded in place in the ADR or roadmap.

When a question is answered, record the answer in the owning doc and remove it here. Numbers are not reused.

## 1. May the listener figures module write to the database for each listener?

- **The rule:** [ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md), decision 2, says listener numbers are never counted with a database write per listener.
- **What happens today:** the optional listener-statistics module (`analytics`, called "Listener figures" on screen, off by default) writes one row update per playing device every 5 minutes. The interval is an admin setting. It has a request limit, and it stops counting when the database is near its limit.
- **Recommendation:** keep it, as an allowed exception for this opt-in module, and say so in ADR 0004.
- **If not:** the module has to count some other way (for example in the coordinator), which costs work and may give rougher figures.
