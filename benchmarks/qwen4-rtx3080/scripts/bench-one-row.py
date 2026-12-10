#!/usr/bin/env python3
"""Measure one Qwen4-35B-A3B row against a running llama-server and print it as a results.csv line.
Standard library only (Python 3.9+). Talks to the server you name and to nvidia-smi, nothing else.
"""
import argparse, csv, json, statistics, subprocess, sys, urllib.request

DEEP_TOKENS = 51000

SHORT_PROMPT = (
    "Explain clearly how mixture-of-experts routing, KV cache quantization, and FlashAttention "
    "tiling interact during autoregressive token generation on a 16 GB GPU. Write a continuous "
    "technical explanation without stopping early."
)

FILLER_PARAGRAPH = (
    "In distributed systems engineering, latency budgets are dominated by memory hierarchy crossings, "
    "queueing contention, and cache-line locality rather than raw arithmetic throughput. When scheduling "
    "concurrent requests against a fixed device memory pool, static partitioning guarantees isolation "
    "while dynamic pooling improves utilization under bursty workloads. "
)

def post(url, body, timeout=1800):
    req = urllib.request.Request(
        url, data=json.dumps(body).encode("utf-8"), headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))

def count_tokens(url, text):
    # llama-server's /tokenize sits at the server root, not under /v1
    root = url.rstrip("/")
    root = root[:-3] if root.endswith("/v1") else root
    return len(post(root + "/tokenize", {"content": text})["tokens"])

def section(i):
    return f"[Section {i:04d}] " + FILLER_PARAGRAPH + f"Reference marker M-{i:04d}-{(i * 7919) % 10000:04d}.\n\n"

def build_51k_prompt(url):
    # Numbered paragraphs, as many as the server's own tokenizer says make about 51,000 tokens
    per_section = count_tokens(url, "".join(section(i) for i in range(1, 21))) / 20
    n = round(DEEP_TOKENS / per_section)
    return "".join(section(i) for i in range(1, n + 1)) + (
        "\nNow write a clear, continuous technical summary of the themes discussed above without stopping early."
    )

def nvidia_vram_mib():
    # First NVIDIA card only, everything on it (the desktop too). Other cards: fill vram_used_mib in by hand.
    try:
        out = subprocess.check_output(
            ["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
            text=True, timeout=5
        )
        return int(out.strip().splitlines()[0].strip())
    except Exception:
        return ""

def run_one(url, model, prompt, max_tokens):
    d = post(url.rstrip("/") + "/chat/completions", {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": max_tokens,
        "temperature": 0,
        "ignore_eos": True,
        "cache_prompt": False,
        "chat_template_kwargs": {"enable_thinking": False},
    })
    tim, usg = d["timings"], d.get("usage", {})
    return {
        "prompt_tokens": usg.get("prompt_tokens", 0),
        "completion_tokens": usg.get("completion_tokens", 0),
        "pp": round(tim["prompt_per_second"], 1),
        "tg": round(tim["predicted_per_second"], 1),
    }

def main():
    ap = argparse.ArgumentParser(description="Benchmark one Qwen4 row for results.csv")
    ap.add_argument("--url", default="http://127.0.0.1:8080/v1")
    ap.add_argument("--model", default="Qwen4-35B-A3B")
    ap.add_argument("--gpu", required=True)
    ap.add_argument("--vram-gb", required=True)
    ap.add_argument("--os", required=True)
    ap.add_argument("--build", required=True, help="e.g. 'b13056 (CUDA 12.4)'")
    ap.add_argument("--weight-quant", required=True, help="e.g. UD-IQ2_XXS")
    ap.add_argument("--kv-quant", required=True, help="e.g. f16 or q8_0")
    ap.add_argument("--ctx", type=int, required=True)
    ap.add_argument("--slots", type=int, default=1)
    ap.add_argument("--offload", default="per_layer_token_embd=CPU")
    ap.add_argument("--mode", choices=["short", "51k"], required=True)
    ap.add_argument("--runs", type=int, default=1)
    ap.add_argument("--max-tokens", type=int, default=256)
    ap.add_argument("--notes", default="")
    args = ap.parse_args()
    if args.mode == "51k" and args.ctx // args.slots < DEEP_TOKENS + 1000:
        ap.error("51k mode needs at least 52,000 tokens of context per slot (start the server with -c 65536)")

    prompt = SHORT_PROMPT if args.mode == "short" else build_51k_prompt(args.url)
    tgs, pps = [], []
    for i in range(args.runs):
        m = run_one(args.url, args.model, prompt, args.max_tokens)
        tgs.append(m["tg"])
        pps.append(m["pp"])
        print(f"# run {i+1}/{args.runs}: prompt_tokens={m['prompt_tokens']} completion_tokens={m['completion_tokens']} "
              f"pp={m['pp']} tok/s tg={m['tg']} tok/s", file=sys.stderr)

    med_tg = round(statistics.median(tgs), 1)
    med_pp = round(statistics.median(pps), 1)
    deep = args.mode == "51k"
    row = [
        args.gpu, args.vram_gb, args.os, args.build, args.model, args.weight_quant,
        args.kv_quant, args.ctx, args.slots, args.offload,
        "" if deep else med_tg, med_tg if deep else "", med_pp if deep else "",
        nvidia_vram_mib(), args.runs, args.notes,
    ]
    print("\n# Add this line to results.csv:", file=sys.stderr)
    csv.writer(sys.stdout, lineterminator="\n").writerow(row)

if __name__ == "__main__":
    main()
