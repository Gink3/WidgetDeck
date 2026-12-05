import os
import secrets
import unittest
from urllib.parse import urlsplit
from browser_auth import auth_form


@unittest.skipUnless(os.environ.get('UTILITY_TEST_BASE_URL'),'Requires development deployment and Chromium')
class UtilityNavigationBrowserTests(unittest.TestCase):
    def test_search_categories_saved_order_and_mobile_menu(self):
        from playwright.sync_api import sync_playwright,expect
        base=os.environ['UTILITY_TEST_BASE_URL'];self.assertIn(urlsplit(base).hostname,('127.0.0.1','localhost'))
        with sync_playwright() as pw:
            browser=pw.chromium.launch(**({'executable_path':os.environ['WORKSPACE_TEST_CHROMIUM']} if os.environ.get('WORKSPACE_TEST_CHROMIUM') else {}));context=browser.new_context(viewport={'width':375,'height':900})
            result=context.request.post(base+'/register',form={**auth_form(context.request,base),'username':'menu-'+secrets.token_hex(5),'password':secrets.token_urlsafe(30)},max_redirects=0)
            self.assertEqual(result.status,302)
            page=context.new_page();errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
            page.goto(base+'/')
            page.evaluate("localStorage.setItem('dashboard.home.widget-order.v1',JSON.stringify(['frontline-command','wordle']))")
            page.reload()
            expect(page.locator('.card[data-category="Games"]').first).to_have_attribute('data-widget-id','frontline-command')
            page.locator('#utility-category').select_option('Data')
            expect(page.locator('.card:visible')).to_have_count(3)
            expect(page.get_by_role('combobox',name='Utilities',exact=True)).to_be_visible();expect(page.locator('#catalogue-filter-scope')).to_contain_text('Search, favourites and recent work include all categories')
            page.locator('#utility-search').fill('paint')
            expect(page.locator('.card:visible')).to_have_count(1)
            page.locator('#utility-search').fill('wiki');expect(page.locator('#home-search-results [role=option][data-utility=wiki]')).not_to_have_count(0)
            page.locator('#utility-search').fill('no-such-tool')
            expect(page.locator('#utility-results')).to_contain_text('No utilities found')
            page.get_by_role('button',name='Menu',exact=True).click()
            page.locator('[data-utility-group=Knowledge]>summary').click()
            page.locator('[data-utility-group=Knowledge] [data-utility-menu-search]').fill('wiki')
            expect(page.locator('.utility-menu-group a:visible')).to_have_count(1)
            page.locator('.utility-menu-group a:visible').click()
            expect(page).to_have_url(base+'/tools/wiki/')
            self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'),375)
            self.assertEqual(errors,[])
            context.close();browser.close()

    def test_group_buttons_scoped_search_keyboard_and_responsive_layout(self):
        from playwright.sync_api import sync_playwright,expect
        base=os.environ['UTILITY_TEST_BASE_URL'];self.assertIn(urlsplit(base).hostname,('127.0.0.1','localhost'))
        with sync_playwright() as pw:
            browser=pw.chromium.launch(**({'executable_path':os.environ['WORKSPACE_TEST_CHROMIUM']} if os.environ.get('WORKSPACE_TEST_CHROMIUM') else {}))
            context=browser.new_context(viewport={'width':1440,'height':900},service_workers='block');page=context.new_page()
            self.assertEqual(context.request.post(base+'/register',form={**auth_form(context.request,base),'username':'groups-'+secrets.token_hex(5),'password':secrets.token_urlsafe(30)},max_redirects=0).status,302)
            page.goto(base+'/');nav=page.locator('#main-navigation');groups=nav.locator('[data-utility-group]')
            names=groups.evaluate_all('nodes=>nodes.map(n=>n.dataset.utilityGroup)');self.assertIn('Games',names);self.assertIn('Knowledge',names)
            games=nav.locator('[data-utility-group=Games]');knowledge=nav.locator('[data-utility-group=Knowledge]')
            games.locator('summary').click();games.locator('input').fill('does-not-exist')
            expect(games.locator('[data-utility-menu-empty]')).to_be_visible()
            knowledge.locator('summary').click();expect(games).not_to_have_attribute('open','')
            expect(knowledge.locator('input')).to_have_value('');knowledge.locator('input').fill('wiki');expect(knowledge.locator('a:visible')).to_have_count(1)
            page.keyboard.press('Escape');expect(knowledge.locator('summary')).to_be_focused();expect(knowledge).not_to_have_attribute('open','')
            page.goto(base+'/tools/wiki/new');expect(page.locator('[data-utility-group=Knowledge]>summary')).to_have_class('active');page.keyboard.press('Escape')
            for width in (320,375,720,721,900,1440):
                page.set_viewport_size({'width':width,'height':900})
                if width<=720:page.get_by_role('button',name='Menu',exact=True).click()
                group=page.locator('[data-utility-group=Knowledge]');group.locator('summary').click();expect(group.locator('.nav-menu-list')).to_be_visible()
                box=group.locator('.nav-menu-list').bounding_box();self.assertGreaterEqual(box['x'],0);self.assertLessEqual(box['x']+box['width'],width+1)
                self.assertLessEqual(page.evaluate('document.documentElement.scrollWidth'),width)
                page.keyboard.press('Escape')
                if width<=720:page.keyboard.press('Escape')
            fallback=browser.new_context(java_script_enabled=False,storage_state=context.storage_state(),viewport={'width':320,'height':850});plain=fallback.new_page();plain.goto(base+'/')
            plain.locator('[data-utility-group=Knowledge]>summary').click();expect(plain.locator('[data-utility-group=Knowledge] a[href="/tools/wiki/"]')).to_be_visible()
            self.assertLessEqual(plain.evaluate('document.documentElement.scrollWidth'),320)
            browser.close()
