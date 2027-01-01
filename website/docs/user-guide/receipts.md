---
title: Receipts and books
sidebar_position: 6
---

# Receipts and books

Give any of your agents a receipt: a photo, a PDF, or just "12.90 at the market". The agent writes it down, and it prints on your screen.

Open it from the menu: **Receipts & Books**.

- **Receipts** is the list. Search it, filter it by category, shop, time, amount, picture or VAT, sort it, group it. Press a receipt to open it with its picture. A wrong one: take it out there, and Undo brings it back.
- **Books** counts the same receipts: what came in and what went out, by day, by month and by category. Press a bar or a category to see its receipts.
- **Big screen in the world**, at the top of the window: choose an agent, and the books stand beside that agent, large. Right, left or behind.

## Tell an agent how

The first time, the window shows a line to copy for your agent. The agent finds the small program for it beside its other tools. By hand, in the folder of the Oasis:

`node packages/oasis-agent-engine/scripts/receipt.mjs --shop "Corner Market" --amount 12.90 --vat 20% --category Groceries --picture photo.jpg`

`--help` shows the rest: money that came in (`--in`), a list (`--list 2027-01`), a correction (`--fix`), and taking one out (`--remove`).

The same shop, day and amount twice is refused, so no receipt counts double by mistake. One book has one currency.

## Where it is kept

In `data/books` in the folder of the Oasis, on this computer only. The Oasis never sends it anywhere, and online visitors never see it. To keep a copy, copy that folder.

An agent that runs on a model in the cloud does read the receipt you give it, like anything else you show it.

These are your own notes, not bookkeeping for the tax office.
