import asyncio, json, base64
from playwright.async_api import async_playwright
URL = "file:///home/claude/editor/out/index.html"
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--autoplay-policy=no-user-gesture-required"])
        ctx = await b.new_context(viewport={"width": 1500, "height": 1000}, accept_downloads=True)
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGEERROR " + str(e)))
        pg.on("console", lambda m: errs.append(f"console.{m.type}: {m.text}") if m.type in ("error",) else None)
        await pg.goto(URL)
        await pg.wait_for_function("window.App && App.good", timeout=20000)
        # --- paint a wall stroke on THE KEEP map
        cv = pg.locator("canvas.map")
        box = await cv.bounding_box()
        cell = box["width"] / 16
        await pg.click("button[title='Paint cells']")
        before = await pg.evaluate("App.P.levels[0].map[11]")
        await pg.mouse.move(box["x"] + cell * 3.5, box["y"] + cell * 11.5)
        await pg.mouse.down(); await pg.mouse.move(box["x"] + cell * 8.5, box["y"] + cell * 11.5, steps=6); await pg.mouse.up()
        after = await pg.evaluate("App.P.levels[0].map[11]")
        print("row 11 before", before, "after", after)
        await pg.wait_for_timeout(400)
        print("status after paint:", (await pg.inner_text("#status"))[:80].replace("\n", " | "))
        await pg.screenshot(path="/tmp/it_paint.png")
        await pg.keyboard.press("Control+z")
        print("undo restores:", await pg.evaluate("App.P.levels[0].map[11]") == before)
        # --- select a cell, set floor/ceiling via inspector
        await pg.click("button[title^='Select']")
        await cv.click(position={"x": cell * 9.5, "y": cell * 13.5})
        sel = await pg.evaluate("App.sel.cell")
        print("selected", sel)
        ceil = pg.locator("label:text('Ceiling') + select")
        await ceil.select_option("")  # open sky
        await pg.wait_for_timeout(300)
        print("cell now", await pg.evaluate("App.P.levels[0].map[13][9]"), "opens:", await pg.evaluate("JSON.stringify(App.P.themes[0].opens)"))
        # add an event via quick template
        await pg.click("button:text('Healing spring')")
        print("event:", await pg.evaluate("JSON.stringify(App.P.levels[0].events.find(e=>e.at[0]==9&&e.at[1]==13))"))
        await pg.wait_for_timeout(400)
        print("status:", (await pg.inner_text("#status"))[:60].replace("\n", " | "))
        await pg.screenshot(path="/tmp/it_event.png")
        # --- play from here
        await pg.click("button:text('Play from here')")
        await pg.wait_for_timeout(3500)
        await pg.screenshot(path="/tmp/it_play_here.png")
        await pg.keyboard.down("ArrowUp"); await pg.wait_for_timeout(1500); await pg.keyboard.up("ArrowUp")
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path="/tmp/it_play_walk.png")
        ram = await pg.evaluate("(()=>{const E=App.LAY.syms; return 'ok'})()")
        await pg.keyboard.press("Escape")
        # --- play from title
        await pg.click("button:text('▶ Play')")
        await pg.wait_for_timeout(2500)
        await pg.screenshot(path="/tmp/it_play_title.png")
        await pg.keyboard.press("Escape")
        # --- export ROM
        async with pg.expect_download() as dl:
            await pg.click("button:text('Export ROM (.sms)')")
        d = await dl.value
        path = "/tmp/editor_export.sms"
        await d.save_as(path)
        data = open(path, "rb").read()
        print("export:", d.suggested_filename, len(data), data[0x7FF0:0x7FF8])
        # project save
        async with pg.expect_download() as dl:
            await pg.click("button:text('Save project')")
        d = await dl.value; await d.save_as("/tmp/editor_project.json")
        print("project saved", len(open("/tmp/editor_project.json").read()))
        print("\n".join(errs) or "no page errors")
        await b.close()
asyncio.run(main())
