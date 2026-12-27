"""Fabrique public/index.html à partir de la page de l'artefact : python3 build.py <index.html>"""
import re, sys
s = open(sys.argv[1], encoding="utf-8").read()
s, n = re.subn(r'<meta name="claude:search"[^>]*>\n', '<meta name="robots" content="noindex">\n<meta name="theme-color" content="#ffd24a">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="Frigo Chef">\n<link rel="manifest" href="/manifest.webmanifest">\n<link rel="icon" href="/icone-192.png">\n<link rel="apple-touch-icon" href="/icone-192.png">\n<script src="/serveur.js"></script>\n', s)
assert n == 1
open("public/index.html", "w", encoding="utf-8").write(s)
