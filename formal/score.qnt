// The input is a complete observation, not a DNS packet. Authenticated DNS,
// HTTPS parsing, NS/DS and nontrivial SPF expressions are outside this model.
// A present DMARC record has rua and sp. "silent" SPF is exactly v=spf1 -all.
// "conflict" means a duplicate BIMI TXT finding. Failure to score is -1.
module score {
  type Evidence = {
    dmarc: str, dkim: str, spf: str, mx: str, sts: str, dane: str, rpt: str, conflict: bool
  }
  pure val healthy = {
    dmarc: "reject", dkim: "ok", spf: "ok", mx: "normal",
    sts: "enforce", dane: "validated", rpt: "present", conflict: false
  }
  pure val outage = {
    dmarc: "unknown", dkim: "unknown", spf: "unknown", mx: "normal",
    sts: "unknown", dane: "unknown", rpt: "unknown", conflict: false
  }
  pure def unavailable(e: Evidence): bool =
    e.dmarc == "unknown" and e.dkim == "unknown" and e.spf == "unknown"
  pure def noMail(e: Evidence): bool =
    e.mx == "null" and e.spf == "silent" and e.dmarc == "reject" and e.dkim != "ok"

  pure def authLoss(e: Evidence): int = {
    val dm = if (e.dmarc == "missing") 35 else if (e.dmarc == "none") 15
             else if (e.dmarc == "quarantine") 6 else 0
    val dk = if (e.dkim == "missing" and not(noMail(e))) 18 else 0
    val sp = if (e.spf == "missing") 15 else 0
    dm + dk + sp
  }

  pure def inboundLoss(e: Evidence): int = {
    val sts = if (e.sts == "testing") 3
              else if (Set("unchecked", "unknown", "enforce").contains(e.sts)) 0 else 5
    val dane = if (e.dane == "partial") 3
               else if (Set("missing", "invalid").contains(e.dane)) 5 else 0
    val rpt = if (e.rpt == "missing") 2 else if (e.rpt == "invalid") 3 else 0
    if (e.mx == "null") 0 else sts + dane + rpt + (if (e.mx == "mixed") 25 else 0)
  }

  pure def assess(e: Evidence): int = {
    val remaining = 100 - authLoss(e) - inboundLoss(e) - (if (e.conflict) 3 else 0)
    if (unavailable(e)) -1 else if (remaining < 0) 0 else remaining
  }

  var evidence: Evidence
  var result: int
  action publish(e: Evidence): bool = all { evidence' = e, result' = assess(e) }
  action init = publish(healthy)
  action step = any {
    { nondet dm = Set("unknown", "missing", "none", "quarantine", "reject").oneOf()
      publish(evidence.with("dmarc", dm)) },
    { nondet dk = Set("unknown", "missing", "ok").oneOf()
      publish(evidence.with("dkim", dk)) },
    { nondet sp = Set("unknown", "missing", "ok", "silent").oneOf()
      publish(evidence.with("spf", sp)) },
    { nondet mx = Set("normal", "null", "mixed").oneOf()
      publish(evidence.with("mx", mx)) },
    { nondet sts = Set("unchecked", "unknown", "none", "missing", "invalid",
                       "unavailable", "mismatch", "testing", "enforce").oneOf()
      publish(evidence.with("sts", sts)) },
    { nondet dane = Set("unknown", "unverified", "missing", "invalid", "partial", "validated").oneOf()
      publish(evidence.with("dane", dane)) },
    { nondet rpt = Set("unknown", "invalid", "missing", "present").oneOf()
      publish(evidence.with("rpt", rpt)) },
    publish(evidence.with("conflict", not(evidence.conflict))),
    publish(evidence), publish(outage), publish(healthy),
  }

  val consistent = all {
    if (unavailable(evidence)) result == -1 else 0 <= result and result <= 100,
    evidence == healthy implies result == 100,
    evidence.mx == "null" implies result == assess(evidence
      .with("sts", "missing").with("dane", "missing").with("rpt", "invalid")),
    evidence.mx == "mixed" implies result <= 75,
    evidence.mx != "null" and evidence.sts == "unavailable" implies result <= 95,
    evidence.conflict implies result <= 97,
  }

  run retryTest = init.expect(result == 100)
    .then(publish(healthy.with("conflict", true))).expect(result == 97)
    .then(publish(evidence)).expect(result == 97)
    .then(publish(outage)).expect(result == -1)
    .then(publish(healthy)).expect(result == 100)

  run inboundTest = init
    .then(publish(healthy.with("sts", "testing").with("dane", "partial").with("rpt", "missing")))
    .expect(result == 92)
    .then(publish(evidence.with("mx", "null"))).expect(result == 100)
    .then(publish(evidence.with("dkim", "missing"))).expect(result == 82)
    .then(publish(evidence.with("spf", "silent"))).expect(result == 100)

  run floorTest = init
    .then(publish({ dmarc: "missing", dkim: "missing", spf: "missing", mx: "mixed",
                    sts: "unavailable", dane: "invalid", rpt: "invalid", conflict: true }))
    .expect(result == 0)

  // Negative control: retain the last score after the DNS evidence disappears.
  action faulty = all { evidence' = outage, result' = result }
}
