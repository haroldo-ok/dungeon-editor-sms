import asyncio, json
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--autoplay-policy=no-user-gesture-required"])
        ctx = await b.new_context(viewport={"width": 1500, "height": 1000}, accept_downloads=True)
        pg = await ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGEERROR " + str(e) + str(e.stack)[:400]))
        pg.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" else None)
        await pg.goto("file:///home/claude/editor/out/index.html")
        await pg.wait_for_function("window.App && App.good", timeout=20000)
        st = lambda: pg.evaluate("App.result.errors.map(e=>e.message)")
        await pg.evaluate("App.tab='npcs'; App.sel.npc=2; App.render()")   # BROM
        box = lambda: pg.evaluate("(()=>{const c=document.querySelector('main canvas[style*=\"464\"]'); return c? 1:0})()")
        # simulate Brom: 2 SAYs, then the ASK with no gold -> YES -> short
        await pg.click("button:text('Talk to BROM')")
        for i in range(2): await pg.click("button:text('1  NEXT')")
        await pg.click("button:text('YES')")
        await pg.click("button:text('1  NEXT')")
        log = await pg.inner_text("main .fit[style*='pre-wrap']")
        print("BROM sim log:\n" + log)
        # give 50 gold and talk again -> deal
        await pg.fill("main input[style*='80px']", "50"); await pg.press("main input[style*='80px']", "Tab")
        await pg.click("button:text('Talk again')")
        await pg.click("button:text('YES')"); await pg.click("button:text('1  NEXT')")
        log = await pg.inner_text("main .fit[style*='pre-wrap']")
        print("...after deal:\n" + "\n".join(log.splitlines()[-6:]))
        await pg.screenshot(path="/tmp/npc_sim.png")
        # new NPC, edit its first line, place it in the keep, check compile and flags table
        await pg.click("main .list .acts button:text('+ New')")
        nid = await pg.evaluate("App.P.npcs[App.P.npcs.length-1].id")
        await pg.fill("label:text('Name') + input", "HERMIT"); await pg.press("label:text('Name') + input", "Enter")
        # add an ASK at top level via the add select
        sel = pg.locator("main .script >> nth=0").locator(":scope > .addrow select")
        await sel.select_option("ASK")
        await pg.wait_for_timeout(200)
        talk = await pg.evaluate(f"JSON.stringify(App.P.npcs.find(n=>n.id=='{nid}').talk)")
        print("new NPC talk:", talk)
        await pg.evaluate("App.tab='levels'; App.sel.level=0; App.render()")
        await pg.click("button[title='Place monsters and props']")
        await pg.click(".brush[title='HERMIT']")
        cv = pg.locator("canvas.map"); bx = await cv.bounding_box(); c = bx["width"] / 16
        await cv.click(position={"x": c * 2.5, "y": c * 5.5})      # a wall: refused
        print("in wall refused:", await pg.evaluate(f"!App.P.levels[0].objects.some(o=>o[0]=='{nid}')"))
        await cv.click(position={"x": c * 4.5, "y": c * 1.5})
        print("placed:", await pg.evaluate(f"JSON.stringify(App.P.levels[0].objects.filter(o=>o[0]=='{nid}'))"))
        await pg.wait_for_timeout(400)
        print("errors:", await st())
        await pg.screenshot(path="/tmp/npc_level.png")
        await pg.click("button:text('Edit what they say →')")
        await pg.wait_for_timeout(200)
        print("tab now:", await pg.evaluate("App.tab"), await pg.evaluate("App.P.npcs[App.sel.npc].name"))
        await pg.screenshot(path="/tmp/npc_new.png", full_page=False)
        # export + play from next to the hermit (facing west at 3,5)
        async with pg.expect_download() as dl:
            await pg.click("button:text('Export ROM (.sms)')")
        await (await dl.value).save_as("/tmp/npc_new.sms")
        async with pg.expect_download() as dl:
            await pg.click("button:text('Save project')")
        await (await dl.value).save_as("/tmp/npc_new.json")
        print("\n".join(errs) or "no page errors")
        await b.close()
asyncio.run(main())
