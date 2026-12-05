#!/usr/bin/env python3
"""2-minute CSC5056 live presentation E2E simulation + step timings & screenshots."""
import argparse
import json
import os
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

FALLBACK_CHROME_PATH = (
    "/Users/xinyangzhai/Library/Caches/ms-playwright/"
    "chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell"
)


def launch_browser(p):
    try:
        return p.chromium.launch(headless=True)
    except Exception:
        if os.path.exists(FALLBACK_CHROME_PATH):
            return p.chromium.launch(headless=True, executable_path=FALLBACK_CHROME_PATH)
        return p.chromium.launch(headless=True, channel="chrome")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", required=True)
    parser.add_argument("--shots-dir", required=True)
    parser.add_argument("--sample-pdf", required=True)
    args = parser.parse_args()

    shots = Path(args.shots_dir)
    shots.mkdir(parents=True, exist_ok=True)
    console_errors = []
    page_errors = []
    timings = []

    def mark(step_name, t0):
        elapsed = round(time.monotonic() - t0, 2)
        timings.append({"step": step_name, "elapsed_s": elapsed})
        print(f"[SIM {elapsed:5.2f}s] {step_name}", flush=True)

    t_start = time.monotonic()

    with sync_playwright() as p:
        browser = launch_browser(p)
        try:
            ctx = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
            page = ctx.new_page()
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            # Pre-stage: Open page & test Reset demo state
            page.goto(args.url, wait_until="networkidle")
            page.wait_for_selector('[data-paper-page="7"]')
            page.locator('[data-action="open-help"]').first.click()
            page.wait_for_selector(".demo-route-box")
            page.locator('[data-action="reset-demo"]').click()
            page.wait_for_selector('[data-paper-page="7"]')
            mark("00_prestage_reset_demo", t_start)

            # Beat 1 (0:00-0:25): Slim reading workspace, Collapse/Expand AI, Bilingual switch, Offline ECDICT + Quick Ask
            topbar_h = page.locator(".topbar").evaluate("el => Math.round(el.getBoundingClientRect().height)")
            assert topbar_h <= 48, f"topbar height {topbar_h} > 48"
            sp_pct = page.evaluate("Math.round(document.querySelector('.source-panel').getBoundingClientRect().width / window.innerWidth * 1000) / 10")
            assert 66.0 <= sp_pct <= 72.5, f"sourcePanel width {sp_pct}% out of [66, 72.5]"

            page.locator('[data-action="toggle-focus"]').first.click()
            page.wait_for_timeout(100)
            assert page.locator(".insights-panel").is_hidden()
            page.locator('[data-action="toggle-focus"]').first.click()
            page.wait_for_timeout(100)
            assert page.locator(".insights-panel").is_visible()

            page.locator('[data-action="toggle-lang"]').click()
            page.wait_for_timeout(100)
            assert "Can we directly compare" in page.locator('[data-action="paper-preset"]').nth(2).text_content()
            page.locator('[data-action="toggle-lang"]').click()
            page.wait_for_timeout(100)
            page.screenshot(path=str(shots / "01-sim-slim-bilingual.png"))
            mark("01_beat1_slim_bilingual", t_start)

            # Offline ECDICT lookup on "cohort" + isolated Quick Ask
            page.evaluate("""() => {
              const p = document.querySelector('[data-paper-page="7"] [data-source-target="paragraph-0"] p');
              const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
              let node;
              while (node = walker.nextNode()) {
                const idx = node.nodeValue.indexOf('cohort');
                if (idx >= 0) {
                  const range = document.createRange();
                  range.setStart(node, idx);
                  range.setEnd(node, idx + 'cohort'.length);
                  const sel = window.getSelection();
                  sel.removeAllRanges();
                  sel.addRange(range);
                  document.querySelector('.continuous-reader').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
                  break;
                }
              }
            }""")
            page.wait_for_selector("#selection-toolbar:not([hidden]) .dict-head strong")
            assert "cohort" in page.locator("#selection-toolbar .dict-head strong").text_content().lower()
            page.locator('[data-action="toolbar-quick"]').click()
            page.wait_for_selector(".quick-ask-popover")
            page.locator("#quick-ask-input").fill("8.4 个百分点是什么意思？")
            page.locator('#quick-ask-form button[type="submit"]').click()
            page.wait_for_selector(".quick-ask-body .assistant-answer-text")
            page.screenshot(path=str(shots / "02-sim-dict-quickask.png"))
            page.locator('[data-action="close-quick-ask"]').click()
            mark("02_beat1_dict_quickask", t_start)

            # Beat 2 (0:25-1:00): Hybrid RAG comparability + Evidence & Exception Check + Table S6 row highlight + Marker Rail + Focus Lens
            page.locator('[data-action="paper-preset"]').nth(2).click()
            page.wait_for_selector(".verification-card")
            page.locator(".answer-evidence summary").click()
            page.wait_for_selector(".answer-evidence[open]")
            page.locator('.answer-evidence a, .answer-evidence [data-target="table-row-4"]').first.click()
            page.wait_for_timeout(120)
            assert page.locator('[data-paper-page="6"] [data-source-target="table-row-4"].evidence-highlight').count() == 1
            page.screenshot(path=str(shots / "03-sim-rag-exception-table.png"))

            page.locator('[data-action="set-focus-lens"][data-lens="exception"]').click()
            page.wait_for_timeout(100)
            assert page.locator(".marker-rail .marker-tick.kind-exception").count() >= 1
            page.locator(".marker-rail .marker-tick.kind-exception").first.click()
            page.wait_for_timeout(120)
            page.screenshot(path=str(shots / "04-sim-marker-focus.png"))
            page.locator('[data-action="set-focus-lens"][data-lens="all"]').click()
            mark("03_beat2_rag_exception_marker", t_start)

            # Beat 3 (1:00-1:35): Traceable Note Composer -> Save -> Bidirectional Jump -> Export Markdown
            page.locator('[data-action="collect-answer"]').first.click()
            page.wait_for_selector(".composer-dialog[open]")
            page.locator('[data-block-check="limitation"]').check()
            page.locator('[data-action="compose-next"]').click()
            page.wait_for_selector("#note-title")
            page.locator("#note-title").fill("CSC5056 现场演示核对笔记")
            page.locator('[data-action="save-note"]').click()
            page.wait_for_selector(".note-detail-layout")
            page.locator('.note-provenance [data-action="jump-page"]').first.click()
            page.wait_for_selector('[data-action="return-note"]')
            page.locator('[data-action="return-note"]').click()
            page.wait_for_selector(".note-detail-layout")
            with page.expect_download() as dl_info:
                page.locator('[data-action="export-note"]').first.click()
            dl = dl_info.value
            assert dl.suggested_filename.endswith(".md")
            page.screenshot(path=str(shots / "05-sim-note-bidirectional-export.png"))
            mark("04_beat3_note_bidirectional_export", t_start)

            # Beat 4 (1:35-2:00): Real PDF Import + Hybrid Chunking RAG + Contents Progress
            page.locator('button.view-tab[data-view="reader"]').click()
            page.wait_for_selector(".insights-panel")
            page.locator('[data-action="open-library"]').first.click()
            page.wait_for_selector("#file-upload-input", state="attached")
            page.set_input_files("#file-upload-input", args.sample_pdf)
            page.wait_for_selector('.pdf-sheet[data-paper-page="1"] canvas', timeout=15000)
            page.wait_for_timeout(400)
            page.locator("#paper-question").fill("What limitations or differences prevent comparing A and B?")
            page.locator('#paper-ask-form button[type="submit"]').click()
            page.wait_for_selector(".verification-card")
            page.locator('[data-action="read-tab"][data-tab="contents"]').click()
            page.wait_for_selector(".outline-progress-box")
            page.screenshot(path=str(shots / "06-sim-real-pdf-chunking-rag.png"))
            mark("05_beat4_real_pdf_rag_contents", t_start)

            assert not console_errors, f"Console errors: {console_errors}"
            assert not page_errors, f"Page errors: {page_errors}"

            report = {
                "total_elapsed_s": round(time.monotonic() - t_start, 2),
                "topbar_height_px": topbar_h,
                "source_panel_width_pct": sp_pct,
                "timings": timings,
                "screenshots": sorted(str(p) for p in shots.glob("*.png")),
            }
            (shots / "sim-report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False))
            print(json.dumps(report, indent=2, ensure_ascii=False))
        finally:
            browser.close()


if __name__ == "__main__":
    main()
