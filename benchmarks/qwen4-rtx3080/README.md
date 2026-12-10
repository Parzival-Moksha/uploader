# Qwen4-35B-A3B on a 16 GB laptop GPU

We run Qwen4-35B-A3B (a mixture-of-experts model, 3B active parameters, Unsloth's UD GGUF files) on an RTX 3080 Laptop with 16 GB, through llama.cpp. It drives agents in [the Oasis](https://github.com/Parzival-Moksha/uploader), a 3D world where AI agents live and work.

**Have another card? Add your row.** The steps are below; it takes one script and one line in [`results.csv`](results.csv).

## What we saw

- **63 to 70 tokens per second** on a short prompt with the 2-bit files. All experts sit on the GPU. The 11.5 GB per-layer embedding table stays in system RAM (`-ot per_layer_token_embd=CPU`).
- **43 to 45 tokens per second** with 51,000 tokens already in the context.
- **The 3-bit file does not fit in 16 GB.** Forced onto the card it drops to 18 tokens per second. With the experts of 6 layers on the CPU it reached 46 and 49.

![Decode speed and VRAM per file](charts/decode-speed.svg)

| File | Experts on the CPU | Context | Cache | Short prompt | 51k in context | Card memory | Runs | Script |
|---|---|---:|---|---:|---:|---:|---:|---|
| `UD-IQ2_XXS` | none | 16,384 | `f16` | 69.4 tok/s |  | 11,422 MiB | 1 | the one here |
| `UD-IQ2_XXS` | none | 65,536 | `q8_0` |  | 45.4 tok/s | 12,070 MiB | 1 | the one here |
| `UD-IQ2_XXS` | none | 16,384 | `f16` | 69.8 tok/s |  | 11,445 MiB | 2 | earlier |
| `UD-IQ2_XXS` | none | 65,536 | `q8_0` |  | 44.1 tok/s | 12,059 MiB | 1 | earlier |
| `UD-IQ2_XS` | none | 16,384 | `f16` | 64.0 tok/s |  | 12,473 MiB | 2 | earlier |
| `UD-IQ2_XS` | none | 65,536 | `q8_0` |  | 42.7 tok/s | 13,087 MiB | 1 | earlier |
| `UD-IQ2_S` | none | 16,384 | `f16` | 65.0 tok/s |  | 13,489 MiB | 2 | earlier |
| `UD-IQ2_S` | none | 65,536 | `q8_0` |  | 42.8 tok/s | 14,103 MiB | 1 | earlier |
| `UD-IQ3_S` | 6 layers | 16,384 | `f16` | 47.6 tok/s |  | 15,839 MiB | 2 | earlier |
| `UD-IQ3_S` | 12 layers | 16,384 | `f16` | 35.0 tok/s |  | 13,907 MiB | 2 | earlier |
| `UD-IQ3_S` | 20 layers | 16,384 | `f16` | 26.7 tok/s |  | 10,827 MiB | 2 | earlier |
| `UD-IQ3_S` | none | 16,384 | `f16` | 18.1 tok/s |  | 16,111 MiB | 2 | earlier |

All on one RTX 3080 Laptop (16 GB), 32 GB of system RAM, Windows 11, llama.cpp `b13056` with CUDA 12.4. Reading the 51,000 tokens went at 1,660 to 1,712 tokens per second.

## How far to trust these numbers

- One laptop, one or two runs per row. Treat a gap of a few tokens per second as noise.
- The first two rows came from the script in this folder, one run each, with the card set to +75 MHz core, +200 MHz memory and a 1650 MHz core cap. The script ran on another PC, so we read the card memory on the laptop and typed it in.
- The other ten came from an earlier script with a German prompt: 575 tokens in and 200 out for the short rows, 51,375 in and 100 out for the deep ones. On the `UD-IQ3_S` rows we left the cache type and `--parallel` at llama-server's defaults. The script here uses English prompts and 256 tokens out. On the one file we ran through both, they agree: 69.4 against 69.8 tokens per second on the short prompt, 45.4 against 44.1 on the deep one. The card's clocks may have differed between the two days.
- This page is about speed only. It says nothing about how well each file answers.

## Add your card

You need llama.cpp (`b13056` or newer), Python 3.9 or newer, about 12 GB of free system RAM for the table, and one size from [unsloth/Qwen4-35B-A3B-GGUF](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF). Take both parts and keep them in one folder: `UD-IQ2_XXS` is 11.9 GB plus 11.5 GB for the table.

**1. Short prompt.** Start the server:

```bash
llama-server -m Qwen4-35B-A3B-UD-IQ2_XXS-00001-of-00002.gguf \
  -ngl 99 -ot per_layer_token_embd=CPU \
  -c 16384 --parallel 1 -fa on -ctk f16 -ctv f16 \
  --jinja --host 127.0.0.1 --port 8080
```

Then, on the same machine (the script asks its `nvidia-smi` for the memory), in this folder:

```bash
python scripts/bench-one-row.py --gpu "RTX 4090" --vram-gb 24 --os "Ubuntu 24.04" \
  --build "b13056 (CUDA 12.4)" --weight-quant UD-IQ2_XXS --kv-quant f16 \
  --ctx 16384 --mode short --runs 3
```

**2. 51,000 tokens in the context.** Restart the server with `-c 65536 -ctk q8_0 -ctv q8_0`, then run the same command with `--kv-quant q8_0 --ctx 65536 --mode 51k`.

**3. Send it.** Each run prints one CSV line. Add it to the end of `results.csv` and open a pull request that changes only that file; we redraw the chart. If you don't do pull requests, paste the line into an issue.

Experts on the CPU (`--n-cpu-moe N`), another file or another cache type are all welcome; say so with `--offload`, `--weight-quant` and `--kv-quant`.

## The columns

| Column | Meaning |
|---|---|
| `gpu`, `vram_gb`, `os` | Your card, its memory, your system |
| `llama_cpp_build` | Build and backend, such as `b13056 (CUDA 12.4)` |
| `model`, `weight_quant` | `Qwen4-35B-A3B` and the file, such as `UD-IQ2_XXS` |
| `kv_cache_quant` | Cache type: `f16`, `q8_0`, `q4_0`. Always fill this in, it changes the speed |
| `context_tokens`, `slots` | The server's `-c` and `--parallel`; empty slots means not set |
| `offload` | What you kept off the GPU |
| `decode_short_tok_s` | Writing speed on the short prompt, median |
| `decode_51k_tok_s` | Writing speed with 51,000 tokens in the context, median |
| `prefill_51k_tok_s` | Reading speed for those 51,000 tokens, median |
| `vram_used_mib` | Memory in use on the card, in MiB as `nvidia-smi` prints it, the desktop included. On other cards, type it in |
| `runs` | How many runs the median is from |
| `notes` | Anything odd: a power limit, a spill into shared memory |
