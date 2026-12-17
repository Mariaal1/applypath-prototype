"""Convert the OpenML 'Masters-Degrees--Programs-(mastersportal.eu)' dataset (CC0, id 43738)
into data/programmes-dataset.json for /api/admin {step: "dataset"}.

Usage: python3 scripts/import_openml.py path/to/dataset_43738.pq
Column names are matched loosely because the dump's headers are not documented."""
import sys, json, re, hashlib
import pyarrow.parquet as pq

TRACKS = [
  ("quant", r"quantitative finance|financial (engineering|mathematics)|mathematical finance|computational finance|risk management"),
  ("computing", r"computer science|informatics|artificial intelligence|machine learning|software|computing|cyber"),
  ("data", r"data science|data analytics|statistics|business analytics|big data|bioinformatics|computational biology"),
  ("finance", r"finance|banking|accounting|investment|fintech"),
  ("econ", r"economics|econometrics"),
  ("marketing", r"marketing|brand|advertising"),
  ("management", r"management|business administration|innovation|entrepreneur|mba|product"),
  ("policy", r"public policy|public administration|governance|international relations"),
]
ISO = {"united kingdom":"UK","germany":"DE","france":"FR","netherlands":"NL","spain":"ES","italy":"IT","ireland":"IE","sweden":"SE","denmark":"DK",
  "austria":"AT","belgium":"BE","portugal":"PT","finland":"FI","norway":"NO","poland":"PL","czech republic":"CZ","czechia":"CZ","hungary":"HU","turkey":"TR",
  "switzerland":"CH","united states":"US","canada":"CA","australia":"AU","singapore":"SG","hong kong":"HK","china":"CN","japan":"JP","south korea":"KR",
  "new zealand":"NZ","estonia":"EE","latvia":"LV","lithuania":"LT","greece":"GR","cyprus":"CY","malta":"MT","slovakia":"SK","slovenia":"SI","croatia":"HR",
  "romania":"RO","bulgaria":"BG","serbia":"RS","luxembourg":"LU","iceland":"IS","israel":"IL","united arab emirates":"AE","malaysia":"MY","india":"IN",
  "georgia":"GE","armenia":"AM","kazakhstan":"KZ","russia":"RU","ukraine":"UA","south africa":"ZA","brazil":"BR","mexico":"MX","chile":"CL","argentina":"AR"}
EUR = {"EUR":1, "€":1, "USD":0.92, "$":0.92, "GBP":1.17, "£":1.17, "CHF":1.05, "SEK":0.088, "DKK":0.134, "NOK":0.086, "PLN":0.23, "CZK":0.04, "HUF":0.0025, "AUD":0.6, "CAD":0.67}

def pick(cols, *pats):
  for p in pats:
    for c in cols:
      if re.search(p, c, re.I): return c
  return None

def main(path):
  t = pq.read_table(path).to_pylist()
  cols = list(t[0].keys())
  print("columns:", cols)
  c_title = pick(cols, r"^title$", r"program", r"name")
  c_uni = pick(cols, r"univ", r"school", r"institution")
  c_loc = pick(cols, r"location", r"country")
  c_city = pick(cols, r"city")
  c_fee = pick(cols, r"tuition|fee|price|cost")
  c_dur = pick(cols, r"duration|length")
  c_lang = pick(cols, r"language")
  c_url = pick(cols, r"url|link")
  out, seen = [], set()
  for r in t:
    title = str(r.get(c_title) or "").strip(); uni = str(r.get(c_uni) or "").strip()
    if not title or not uni: continue
    loc = str(r.get(c_loc) or ""); parts = [p.strip() for p in re.split(r",", loc) if p.strip()]
    country = parts[-1] if parts else ""; city = str(r.get(c_city) or (parts[0] if len(parts) > 1 else "") or "")
    cc = ISO.get(country.lower(), "")
    low = title.lower(); track = next((k for k, rx in TRACKS if re.search(rx, low)), "other")
    fee_raw = str(r.get(c_fee) or ""); fee = None
    m = re.search(r"([\d.,]+)", fee_raw.replace(" ", ""))
    if m:
      try:
        v = float(m.group(1).replace(",", ""))
        cur = next((k for k in EUR if k in fee_raw), "EUR")
        fee = round(v * EUR[cur]) if v < 500000 else None
        if fee is not None and re.search(r"full|total|programme", fee_raw, re.I): fee = None
      except ValueError: pass
    pid = "d-" + hashlib.md5((uni + "|" + title + "|" + city).encode()).hexdigest()[:12]
    if pid in seen: continue
    seen.add(pid)
    url = str(r.get(c_url) or "")
    out.append({"id": pid, "school": uni[:160], "degree": title[:200], "country": cc, "countryName": country[:60], "city": city[:80], "track": track,
      "subject": title[:120], "tuitionEur": fee, "tuitionText": fee_raw[:80] or None, "duration": str(r.get(c_dur) or "")[:40] or None,
      "language": str(r.get(c_lang) or "")[:40] or None, "source": url if url.startswith("https://") else "", "cycle": "Check intake"})
  json.dump(out, open("data/programmes-dataset.json", "w"), ensure_ascii=False)
  print(len(out), "programmes written to data/programmes-dataset.json")

if __name__ == "__main__":
  main(sys.argv[1])
