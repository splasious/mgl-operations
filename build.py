#!/usr/bin/env python3
"""Rebuild every MGL module page into server/public.
Usage:  npm install   (once, fetches jsPDF / AutoTable / fflate)
        python3 build.py            # all modules
        python3 build.py invoice    # one module
"""
import os, sys, shutil, subprocess
ROOT = os.path.dirname(os.path.abspath(__file__))
MODULES = {  # module folder: (built file, page served by the server)
    'quotation': ('out/MGL-Freight-Quotation.html', 'quotation.html'),
    'booking': ('out/MGL-Booking.html', 'booking.html'),
    'crm': ('out/MGL-CRM.html', 'crm.html'),
    'dock-receipt': ('out/MGL-Doc-Receipt.html', 'doc-receipt.html'),
    'documentation': ('out/MGL-Documentation.html', 'documentation.html'),
    'invoice': ('out/MGL-Invoice.html', 'invoice.html'),
    'dashboard': ('out/MGL-Dashboard.html', 'dashboard.html'),
    'portal': (None, None),   # writes server/public/portal.html and login.html itself
    'integrations': (None, None),   # API & Integrations: writes server/public/integrations.html itself
    'rates': (None, None),   # Rate Search & History: writes server/public/rates.html itself
    'tracking': (None, None),   # Shipment Tracking: writes server/public/tracking.html itself
    'aes': (None, None),   # AES / ITN: writes server/public/aes.html itself
}
if not os.path.isdir(os.path.join(ROOT, 'node_modules', 'jspdf')):
    sys.exit('Run "npm install" in the project folder first.')
want = sys.argv[1:] or list(MODULES)
for m in want:
    if m not in MODULES: sys.exit(f'Unknown module {m}. Choose from: {", ".join(MODULES)}')
    d = os.path.join(ROOT, 'modules', m); os.makedirs(os.path.join(d, 'out'), exist_ok=True)
    subprocess.run([sys.executable, 'build.py'], cwd=d, check=True, stdout=subprocess.DEVNULL)
    src, page = MODULES[m]
    if src: shutil.copy(os.path.join(d, src), os.path.join(ROOT, 'server', 'public', page))
    print(f'✓ {m}' + (f' → server/public/{page}' if page else ''))
print('Done. Start the server:  cd server && npm start')
