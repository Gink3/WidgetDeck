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
        # Wait until React Flow has fitted all three nodes before using pixel coordinates.
        page.wait_for_function('''() => {
            const node = document.querySelector('.mind-node').getBoundingClientRect();
            const pane = document.querySelector('.react-flow__pane').getBoundingClientRect();
            return node.left > pane.left + 20 && node.top > pane.top + 100;
        }''')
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

    def test_custom_type_and_colors(self):
        from playwright.sync_api import expect
        page = self.page
        nodes = page.locator('.mind-node')
        for index, color in enumerate(['rgb(168, 117, 255)', 'rgb(135, 206, 250)', 'rgb(255, 100, 100)']):
            expect(nodes.nth(index)).to_have_css('border-top-color', color)
        nodes.first.click()
        page.get_by_role('button', name='+ New node type').click()
        name = page.get_by_label('Type name', exact=True)
        name.fill(' IDEA ')
        create = page.get_by_role('button', name='Create and apply')
        expect(create).to_be_disabled()
        name.fill('Decision')
        page.get_by_label('Type color').fill('#23ba77')
        create.click()
        expect(nodes.first.locator('.node-kind')).to_have_text('Decision')
        nodes.nth(1).click()
        page.get_by_role('combobox', name='Type', exact=True).select_option(label='Decision')
        expect(nodes.nth(1)).to_have_css('border-top-color', 'rgb(35, 186, 119)')
        page.get_by_label('Accent color').fill('#ffcc33')
        expect(nodes.nth(1)).to_have_css('border-top-color', 'rgb(255, 204, 51)')
        page.get_by_role('button', name='Use type color').click()
        expect(nodes.nth(1)).to_have_css('border-top-color', 'rgb(35, 186, 119)')
        expect(page.locator('.save-status')).to_have_text('Saved')
        page.reload()
        expect(page.locator('.node-kind').filter(has_text='Decision')).to_have_count(2)
        page.locator('.editor-toolbar .workspace-more > summary').click()
        with page.expect_download() as download:
            page.get_by_role('button', name='SVG', exact=True).click()
        svg = download.value.path().read_text()
        self.assertIn('DECISION', svg)
        self.assertIn('stroke="#23ba77"', svg)
        other = page.request.post(self.base + '/tools/mindmaps/api/maps', data={'name': 'Other'}).json()['map']
        page.goto(self.base + '/tools/mindmaps/' + other['id'])
        nodes.first.click()
        expect(page.locator('.node-detail option')).to_have_count(6)
