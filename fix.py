import re
def edit(f,a,b,c=-1):
    s=open(f,encoding='utf-8',newline='').read(); assert a in s,(f,a)
    open(f,'w',encoding='utf-8',newline='').write(s.replace(a,b,c))
T='tests/e2e/'
f=T+'views-visual.spec.ts'
for name in ['My Reviews distinguishes the target','the thread code starts short']:
    s=open(f,encoding='utf-8',newline='').read()
    i=s.index('test("'+name); j=s.index('page.goto("/?scenario=rich-text");',i); j=s.index('\n',j)+1
    open(f,'w',encoding='utf-8',newline='').write(s[:j]+'  await page.locator("[data-pr-comments-toggle]").click();\n'+s[j:])
edit(f,'await review.getByRole("button", { name: /^Comments \\(/ }).click();','await review.getByRole("heading", { name: /^Comments \\(/ }).click();')
edit(T+'grid-selection.spec.ts',"getByRole(\"button\", { name: /comments/ }).click();",'locator("[data-pr-comments-toggle]").click();')
edit(T+'pane-focus.spec.ts','await preview.getByRole("button", { name: "Reply", exact: true }).click();','await preview.locator("[data-pr-comments-toggle]").click();\n  await preview.getByRole("button", { name: "Reply", exact: true }).click();',1)
edit(T+'preview-columns.spec.ts','','',0) if False else None
s=open(T+'preview-resize.spec.ts',encoding='utf-8').read(); print(s[:1400])
f=T+'browser-preview.spec.ts'
s=open(f,encoding='utf-8',newline='').read()
m=re.search(r'([ \t]*)await expect\(main\.getByText\("Could you add a test for the empty case\?"\)\)',s)
open(f,'w',encoding='utf-8',newline='').write(s[:m.start()]+f'{m[1]}await main.locator("[data-pr-comments-toggle]").click();\n'+s[m.start():])
