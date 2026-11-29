"""Apps Script 웹 앱에 넣을 html 파일을 만든다.

    python build_gas.py

index.html, style.css, image.js, app.js 를 읽어 apps-script/ 폴더에
Index.html, Stylesheet.html, ImageScript.html, AppScript.html 을 만든다.
화면 코드를 고친 뒤에는 이 스크립트를 다시 실행하고, 만들어진 파일을 Apps Script 프로젝트에 붙여 넣는다.
(apps-script/Code.gs 는 서버 코드라 직접 고친다.)
"""
import io
import os
import re

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "apps-script")


def read(name):
    with io.open(os.path.join(ROOT, name), encoding="utf-8") as f:
        return f.read()


def write(name, text):
    with io.open(os.path.join(OUT, name), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def swap(text, old, new):
    if text.count(old) != 1:
        raise SystemExit("index.html 에서 찾지 못했습니다: " + old)
    return text.replace(old, new)


def script(name, key):
    js = read(name)
    if "</script" in js.lower():
        raise SystemExit(name + " 안에 </script 가 있어 html 에 넣을 수 없습니다.")
    return "<script>\n" + stamp(key) + js + "\n</script>\n"


# 배포 버전: Code.gs 의 SERVER_VERSION 을 html 파일 네 개에도 찍어 넣는다.
# 화면이 다섯 파일의 버전을 비교해, Apps Script 에 붙여 넣지 않은 파일이 있으면 알려 준다.
with io.open(os.path.join(OUT, "Code.gs"), encoding="utf-8") as f:
    found = re.search(r"const SERVER_VERSION = '([^']+)';", f.read())
if not found:
    raise SystemExit("apps-script/Code.gs 에서 SERVER_VERSION 을 찾지 못했습니다.")
VERSION = found.group(1)


def stamp(key):
    return 'window.__BUILD = window.__BUILD || {}; window.__BUILD.%s = "%s";\n' % (key, VERSION)


index = read("index.html")
index = swap(index, '<link rel="stylesheet" href="style.css" />', "<?!= include('Stylesheet'); ?>")
index = swap(index, '<script src="image.js"></script>', "<script>" + stamp("index").strip() + "</script>\n  <?!= include('ImageScript'); ?>")
index = swap(index, '<script src="app.js"></script>', "<?!= include('AppScript'); ?>")

write("Index.html", index)
write("Stylesheet.html", "<style>\n" + read("style.css") + '\n:root { --build: "%s"; }\n</style>\n' % VERSION)
write("ImageScript.html", script("image.js", "image"))
write("AppScript.html", script("app.js", "app"))
print("apps-script/ 에 Index.html, Stylesheet.html, ImageScript.html, AppScript.html 을 만들었습니다. (버전 %s)" % VERSION)
