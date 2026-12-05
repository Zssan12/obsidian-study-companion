#!/usr/bin/env python3
"""End-to-end Playwright verification + quantitative before/after viewport measurements."""
import argparse
import json
import os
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


def assert_no_overflow(page, label):
    overflow = page.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
    if overflow:
        sw = page.evaluate("document.documentElement.scrollWidth")
        iw = page.evaluate("window.innerWidth")
        raise AssertionError(f"Horizontal overflow at {label}: scrollWidth={sw} > innerWidth={iw}")


def measure_layout(page):
    return page.evaluate("""() => {
      const vw = window.innerWidth, vh = window.innerHeight;
      const total = vw * vh;
      const topbar = document.querySelector(".topbar")?.getBoundingClientRect();
      const sidebar = document.querySelector(".sidebar")?.getBoundingClientRect();
      const sp = document.querySelector(".source-panel")?.getBoundingClientRect();
      const stage = document.querySelector(".paper-stage")?.getBoundingClientRect();
      const paper = document.querySelector("[data-paper-page]")?.getBoundingClientRect();
      const curPaper = document.querySelector('[data-paper-page="7"]')?.getBoundingClientRect() || paper;
      const panel = document.querySelector(".insights-panel")?.getBoundingClientRect();
      const visiblePaperW = curPaper ? Math.min(curPaper.width, stage?.width || curPaper.width) : 0;
      const visiblePaperH = curPaper && stage
        ? Math.max(0, Math.min(curPaper.bottom, stage.bottom) - Math.max(curPaper.top, stage.top))
        : 0;
      return {
        vw, vh,
        sidebarW: sidebar ? Math.round(sidebar.width) : 0,
        topbarH: topbar ? Math.round(topbar.height) : 0,
        sourcePanelW: sp ? Math.round(sp.width) : 0,
        sourcePanelH: sp ? Math.round(sp.height) : 0,
        sourcePanelWidthPct: sp ? +(sp.width / vw * 100).toFixed(1) : 0,
        sourcePanelAreaPct: sp ? +((sp.width * sp.height) / total * 100).toFixed(1) : 0,
        stageW: stage ? Math.round(stage.width) : 0,
        stageH: stage ? Math.round(stage.height) : 0,
        stageWidthPct: stage ? +(stage.width / vw * 100).toFixed(1) : 0,
        stageHeightPct: stage ? +(stage.height / vh * 100).toFixed(1) : 0,
        stageAreaPct: stage ? +((stage.width * stage.height) / total * 100).toFixed(1) : 0,
        paperW: curPaper ? Math.round(curPaper.width) : 0,
        paperAreaPct: +((visiblePaperW * visiblePaperH) / total * 100).toFixed(1),
        companionW: panel ? Math.round(panel.width) : 0,
      };
    }""")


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

    with sync_playwright() as p:
        browser = launch_browser(p)
        try:
            ctx = browser.new_context(viewport={"width": 1440, "height": 900})
            page = ctx.new_page()
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            # 1. Load initial Chinese desktop workspace & verify slim topbar + 66%-72% PDF width + full height
            page.goto(args.url, wait_until="networkidle")
            page.wait_for_selector('[data-paper-page="7"]')
            assert_no_overflow(page, "1440-zh-initial")
            metrics = measure_layout(page)
            assert metrics["sidebarW"] == 0, f"Expected no permanent sidebar, got {metrics['sidebarW']}"
            assert metrics["topbarH"] <= 48, f"Expected single topbar <= 48px, got {metrics['topbarH']}"
            assert 66.0 <= metrics["sourcePanelWidthPct"] <= 72.5, (
                f"Expected source panel width 66%-72%, got {metrics['sourcePanelWidthPct']}%"
            )
            assert metrics["stageHeightPct"] >= 90.0, (
                f"Expected full vertical reader height >= 90%, got {metrics['stageHeightPct']}%"
            )
            page.screenshot(path=str(shots / "01-desktop-zh-reader.png"))
            page.screenshot(path=str(shots / "after-desktop-zh-reader.png"))

            # 2. Wheel/scroll sync check across pages + Marker Rail click jump
            stage = page.locator(".continuous-reader")
            stage.evaluate("el => { el.scrollTop = el.querySelector('[data-paper-page=\"9\"]').offsetTop; }")
            page.wait_for_timeout(150)
            synced_val = page.locator("#page-select").input_value()
            assert synced_val == "9", f"Expected page 9 after scroll, got {synced_val}"

            marker_count = page.locator(".marker-rail .marker-tick").count()
            assert marker_count >= 3, f"Expected marker rail ticks >= 3, got {marker_count}"
            page.locator('.marker-rail .marker-tick.kind-exception').first.click()
            page.wait_for_timeout(150)

            # 3. Ask comparability question, verify Exception & Completeness Check + Condition table highlight
            page.locator('[data-action="paper-preset"]').nth(2).click()
            page.wait_for_selector(".verification-card")
            page.wait_for_selector(".answer-evidence summary")
            page.locator(".answer-evidence summary").click()
            page.wait_for_selector(".answer-evidence[open]")
            page.locator('.answer-evidence a, .answer-evidence [data-target="table-row-4"]').first.click()
            page.wait_for_timeout(150)
            assert page.locator('[data-paper-page="6"] [data-source-target="table-row-4"].evidence-highlight').count() == 1
            assert_no_overflow(page, "1440-zh-evidence")
            page.screenshot(path=str(shots / "02-desktop-zh-evidence.png"))
            page.screenshot(path=str(shots / "after-desktop-zh-rag-exceptions.png"))

            # 4. Reading Purpose Highlight Focus (Exceptions & Conclusions) + Resizable Splitter + 1-click Collapse
            page.locator('[data-action="set-focus-lens"][data-lens="exception"]').click()
            page.wait_for_timeout(120)
            lens_val = page.locator(".paper-stage").get_attribute("data-focus-lens")
            assert lens_val == "exception", f"Expected exception lens, got {lens_val}"
            assert page.locator(".paper-paragraph.lens-match-exception").count() >= 1
            page.screenshot(path=str(shots / "after-desktop-zh-focus-exception.png"))
            page.locator('[data-action="set-focus-lens"][data-lens="all"]').click()

            # Drag resizer to widen Companion panel, then collapse & expand
            resizer_box = page.locator("#split-resizer").bounding_box()
            assert resizer_box is not None
            cx = resizer_box["x"] + resizer_box["width"] / 2
            cy = resizer_box["y"] + resizer_box["height"] / 2
            page.mouse.move(cx, cy)
            page.mouse.down()
            page.mouse.move(cx - 80, cy, steps=5)
            page.mouse.up()
            page.wait_for_timeout(120)
            widened_w = page.locator(".insights-panel").evaluate("el => Math.round(el.getBoundingClientRect().width)")
            assert widened_w > metrics["companionW"] + 40, (
                f"Expected dragged panel > {metrics['companionW'] + 40}, got {widened_w}"
            )
            # Double-click resizer to reset
            page.locator("#split-resizer").dblclick()
            page.wait_for_timeout(100)

            # One-click collapse & expand
            page.locator('[data-action="toggle-focus"]').first.click()
            page.wait_for_timeout(120)
            assert page.locator(".insights-panel").is_hidden()
            collapsed_metrics = measure_layout(page)
            assert collapsed_metrics["stageWidthPct"] >= 95.0, (
                f"Expected collapsed PDF stage width >= 95%, got {collapsed_metrics['stageWidthPct']}%"
            )
            page.screenshot(path=str(shots / "after-desktop-zh-collapsed.png"))
            page.locator('[data-action="toggle-focus"]').first.click()
            page.wait_for_timeout(120)
            assert page.locator(".insights-panel").is_visible()

            # 5. Clickable Goal Capsule edit in topbar
            page.locator(".goal-capsule").click()
            page.wait_for_selector("#reading-goal")
            page.locator("#reading-goal").fill("核对实验条件与隐藏例外")
            page.locator('[data-action="save-goal"]').click()
            page.wait_for_timeout(100)
            assert "核对实验条件" in page.locator(".goal-capsule-text").text_content()

            # 6. Select English word "cohort" on page 7 -> verify offline ECDICT dictionary popup
            page.locator("#page-select").select_option("7")
            page.wait_for_timeout(150)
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
            dict_word = page.locator("#selection-toolbar .dict-head strong").text_content()
            dict_meaning = page.locator("#selection-toolbar .dict-meaning").text_content()
            assert "cohort" in dict_word.lower(), f"Expected cohort in dict, got {dict_word}"
            assert len(dict_meaning.strip()) > 0
            page.screenshot(path=str(shots / "03-desktop-zh-dict-toolbar.png"))

            # 7. Open Quick Ask from toolbar and ask a side question
            page.locator('[data-action="toolbar-quick"]').click()
            page.wait_for_selector(".quick-ask-popover")
            page.locator("#quick-ask-input").fill("8.4 个百分点是什么意思？")
            page.locator('#quick-ask-form button[type="submit"]').click()
            page.wait_for_selector(".quick-ask-body .assistant-answer-text")
            page.screenshot(path=str(shots / "04-desktop-zh-quick-ask.png"))
            page.locator('[data-action="close-quick-ask"]').click()

            # 8. Collect main answer -> 2-step Note Composer -> save -> bidirectional return -> export
            page.locator('[data-action="collect-answer"]').first.click()
            page.wait_for_selector(".composer-dialog[open]")
            page.locator('[data-block-check="limitation"]').check()
            page.locator('[data-action="compose-next"]').click()
            page.wait_for_selector("#note-title")
            page.locator("#note-title").fill("CSC5056 Demo · 证据与条件核对笔记")
            page.screenshot(path=str(shots / "05-desktop-zh-note-editor.png"))
            page.locator('[data-action="save-note"]').click()
            page.wait_for_selector(".note-detail-layout")
            page.screenshot(path=str(shots / "06-desktop-zh-saved-note.png"))

            page.locator('.note-provenance [data-action="jump-page"]').first.click()
            page.wait_for_selector('[data-action="return-note"]')
            page.locator('[data-action="return-note"]').click()
            page.wait_for_selector(".note-detail-layout")
            with page.expect_download() as dl_info:
                page.locator('[data-action="export-note"]').first.click()
            dl = dl_info.value
            assert dl.suggested_filename.endswith(".md"), f"Expected .md download, got {dl.suggested_filename}"

            # 9. Switch to English UI & verify reader + Contents progress + Teach
            page.locator('[data-action="toggle-lang"]').click()
            page.locator('button.view-tab[data-view="reader"]').click()
            page.wait_for_selector(".insights-panel")
            assert_no_overflow(page, "1440-en-reader")
            page.screenshot(path=str(shots / "07-desktop-en-reader.png"))

            page.locator('[data-action="read-tab"][data-tab="contents"]').click()
            page.wait_for_selector(".outline-progress-box")
            page.screenshot(path=str(shots / "10-desktop-en-contents.png"))
            page.locator('[data-action="teach-section"]').first.click()
            page.wait_for_selector(".chat-turn")

            page.locator('[data-action="open-help"]').first.click()
            page.wait_for_selector(".demo-route-box")
            page.screenshot(path=str(shots / "11-desktop-en-demo-guide.png"))
            page.locator('[data-action="close-dialog"]').first.click()

            # 10. Real PDF Upload via PDF.js + Hybrid RAG query on uploaded PDF
            page.locator('[data-action="open-library"]').first.click()
            page.wait_for_selector("#file-upload-input", state="attached")
            page.set_input_files("#file-upload-input", args.sample_pdf)
            page.wait_for_selector('.pdf-sheet[data-paper-page="1"] canvas', timeout=15000)
            page.wait_for_timeout(600)
            canvas_w = page.locator('.pdf-sheet[data-paper-page="1"] canvas').evaluate("c => c.width")
            assert canvas_w > 100, f"Expected PDF.js canvas rendered width > 100, got {canvas_w}"
            # Ask a question on the uploaded real PDF to verify hybrid RAG + Verification Card
            page.locator("#paper-question").fill("What limitations or differences prevent comparing A and B?")
            page.locator('#paper-ask-form button[type="submit"]').click()
            page.wait_for_selector(".verification-card")
            page.screenshot(path=str(shots / "08-desktop-en-real-pdfjs.png"))

            # Verify ⌘K Search works on the uploaded real PDF
            page.keyboard.press("Meta+k")
            page.wait_for_selector("#global-search")
            page.locator("#global-search").fill("Recall")
            page.wait_for_selector(".search-result-list button")
            page.locator('[data-action="close-dialog"]').first.click()

            # 11. Mobile viewport check (390x844)
            m_ctx = browser.new_context(viewport={"width": 390, "height": 844})
            m_page = m_ctx.new_page()
            m_page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            m_page.on("pageerror", lambda err: page_errors.append(str(err)))
            m_page.goto(args.url, wait_until="networkidle")
            m_page.wait_for_selector('[data-paper-page="7"]')
            assert_no_overflow(m_page, "390-mobile")
            m_page.screenshot(path=str(shots / "09-mobile-reader.png"))
            m_ctx.close()

            if console_errors or page_errors:
                raise AssertionError(f"Runtime errors detected! console={console_errors}, page={page_errors}")

            print("AFTER_METRICS:", json.dumps(metrics, ensure_ascii=False))
            print("COLLAPSED_METRICS:", json.dumps(collapsed_metrics, ensure_ascii=False))
            print(
                f"E2E_PASS dict={dict_word} pdf_canvas_w={canvas_w} "
                f"widened_panel={widened_w} markers={marker_count} "
                f"shots={len(list(shots.glob('*.png')))} errors=0"
            )
        finally:
            browser.close()


if __name__ == "__main__":
    main()
