"""Desktop controls against a disposable local dashboard."""
import os
import secrets
import unittest

from browser_auth import auth_form


@unittest.skipUnless(os.getenv('WORKSPACE_TEST_BASE_URL'), 'Requires disposable dashboard')
class MindMapDesktopTests(unittest.TestCase):
    def setUp(self):
        from playwright.sync_api import sync_playwright, expect
        self.base = os.environ['WORKSPACE_TEST_BASE_URL']
        self.assertEqual(self.base, 'http://127.0.0.1:8020')
        pw = sync_playwright().start()
        self.addCleanup(pw.stop)
        browser = pw.chromium.launch(executable_path=os.getenv('WORKSPACE_TEST_CHROMIUM'))
        self.addCleanup(browser.close)
        self.page = browser.new_page(viewport={'width': 1440, 'height': 900})
        self.page.set_default_timeout(6000)
        request = self.page.request
        registration = request.post(self.base + '/register', form={
            **auth_form(request, self.base), 'username': 'map-' + secrets.token_hex(5),
            'password': secrets.token_urlsafe(32)}, max_redirects=0)
        self.assertEqual(registration.status, 302)
        nodes = [dict(id=secrets.token_hex(8), title=kind, type=kind, x=i*270, y=0,
                      width=180, height=50) for i, kind in enumerate(['idea', 'question', 'reference'])]
        result = request.post(self.base + '/tools/mindmaps/api/maps', data={'nodes': nodes, 'name': 'Colors'})
        self.assertEqual(result.status, 201)
        self.map_id = result.json()['map']['id']
        self.page.goto(self.base + '/tools/mindmaps/' + self.map_id)
        expect(self.page.locator('.save-status')).to_have_text('Saved')
        expect(self.page.locator('.mind-node')).to_have_count(3)

    def test_mouse_selection_and_pan(self):
        page = self.page
        nodes = page.locator('.mind-node')
        first, second = [nodes.nth(i).bounding_box() for i in range(2)]
        x, y = first['x'] - 15, first['y'] - 25
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(second['x'] + second['width'] + 10, y + second['height'] + 65, steps=10)
        from playwright.sync_api import expect
        expect(page.locator(".mind-node.selected")).to_have_count(2)
        page.mouse.up()
        expect(page.locator('.mind-node.selected')).to_have_count(2)
        self.assertAlmostEqual(first['x'], nodes.first.bounding_box()['x'], delta=1)
        page.mouse.move(x, y - 60)
        page.mouse.down(button='right')
        page.mouse.move(x + 80, y - 20, steps=10)
        page.mouse.up(button='right')
        self.assertAlmostEqual(first['x'] + 80, nodes.first.bounding_box()['x'], delta=2)
        self.assertAlmostEqual(first['y'] + 40, nodes.first.bounding_box()['y'], delta=2)
        expect(page.locator('.mind-node.selected')).to_have_count(2)
