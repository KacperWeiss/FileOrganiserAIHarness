# Creates a fake "Downloads" folder (149 files in nested folders, with planted
# fake secrets) for trying the organizers safely. Usage:
#   python tools/make-sample-downloads.py <new-folder>   (the folder is replaced)
import os, random, sys, shutil
root = sys.argv[1]
if os.path.exists(root): shutil.rmtree(root)
random.seed(7)
names = []
names += [f"Faktura_FV_{i:03d}_2026.pdf" for i in range(1, 13)]
names += [f"invoice-{m}-2026.pdf" for m in ["jan","feb","mar","apr","may","jun"]]
names += [f"Paragon_{d}.jpg" for d in ["2026-01-12","2026-02-03","2026-03-19","2026-05-07"]]
names += ["Umowa_najmu_mieszkania.pdf","Umowa_o_prace_aneks.docx","NDA_signed.pdf","Regulamin_sklepu.pdf","Contract_freelance_2026.pdf"]
names += ["CV_Jan_Kowalski_2026.pdf","CV_EN_2026.docx","List_motywacyjny.docx","Portfolio_projects.pdf","certificate_aws_practitioner.pdf","Dyplom_inzynier.pdf"]
names += [f"IMG_{2040+i}.jpg" for i in range(14)] + [f"Screenshot 2026-0{m}-1{d} 10{d}2{m}.png" for m in range(1,6) for d in range(1,3)]
names += ["wakacje_chorwacja_01.jpg","wakacje_chorwacja_02.jpg","logo_firma.svg","banner_promo.webp","avatar.png","diagram_architektura.drawio.png"]
names += ["VSCodeUserSetup-x64-1.98.exe","python-3.13.2-amd64.exe","Git-2.55.0-64-bit.exe","OllamaSetup.exe","Discord_Setup.exe","node-v24.21.0-x64.msi","7z2409-x64.exe","Steam_installer.msi"]
names += ["projekt_backup.zip","zdjecia_slub.zip","dokumenty_skany.rar","old_site.tar.gz","fonts_pack.7z","drivers_nvidia.zip"]
names += ["budzet_domowy_2026.xlsx","wydatki_q1.csv","raport_sprzedaz.xlsx","harmonogram_projektu.xlsx","lista_zakupow.csv","Kursy_walut.ods"]
names += ["main.py","script_backup.sh","index.html","styles.css","app.js","docker-compose.yml","notes.md","requirements.txt","query.sql","test_data.json"]
names += ["Słowa światłości - Brandon Sanderson.epub","Wiedźmin_Ostatnie_życzenie.mobi","Clean_Code.pdf","Designing_Data_Intensive_Applications.pdf","Python_Crash_Course.pdf","Pan_Tadeusz.epub"]
names += ["podcast_ep12.mp3","muzyka_relaks.mp3","nagranie_spotkanie.m4a","audiobook_rozdzial1.mp3"]
names += ["film_urodziny.mp4","tutorial_react.mp4","prezentacja_nagranie.mkv"]
names += ["Bilet_PKP_Warszawa_Krakow.pdf","boarding_pass_WAW_BCN.pdf","Rezerwacja_hotel_Barcelona.pdf","ubezpieczenie_podroz.pdf"]
names += ["Wyniki_badan_krwi.pdf","Skierowanie_lekarz.pdf","recepta_2026.pdf"]
names += ["Wyciag_bankowy_2026_01.pdf","Wyciag_bankowy_2026_02.pdf","Harmonogram_splat_kredytu.pdf","Potwierdzenie_przelewu_123.pdf","Lokata_umowa.pdf"]
names += ["PIT-37_2025.pdf","Deklaracja_ZUS_DRA_01.pdf","UPO_e-deklaracja.xml"]
names += ["Instrukcja_pralka_Bosch.pdf","Gwarancja_laptop.pdf","rachunek_prad_marzec.pdf","rachunek_internet_kwiecien.pdf","Ogloszenie_mieszkanie.pdf"]
names += ["Prezentacja_Q2.pptx","Spotkanie_notatki.docx","Agenda_konferencja.pdf","Webinar_slides.pdf"]
names += ["download.pdf","document(1).pdf","file.txt","untitled.png","New Text Document.txt","scan0001.pdf","scan0002.pdf","123456.pdf","temp.tmp","plik.bin"]
names += ["Mapa_szlaki_Tatry.gpx","zaproszenie_wesele.pdf","przepis_sernik.pdf","Lista_prezentow.txt"]
dirs = ["", "", "", "stare", "stare/2025", "telefon", "projekty/web"]
os.makedirs(root)
for n in names:
    d = os.path.join(root, random.choice(dirs)); os.makedirs(d, exist_ok=True)
    p = os.path.join(d, n)
    text_ext = (".txt",".md",".csv",".py",".sh",".html",".css",".js",".yml",".sql",".json")
    with open(p, "wb") as f:
        if n.endswith(text_ext): f.write(f"sample content of {n}\n".encode())
        else: f.write(b"\x00BIN" + n.encode())
# duplicate name in two folders, plus planted secrets
for d in ["", "stare"]:
    with open(os.path.join(root, d, "notatki.txt"), "w", encoding="utf8") as f: f.write("zakupy: mleko, chleb\n")
with open(os.path.join(root, "projekty/web/.env"), "w") as f: f.write("API_KEY=sk-ant-api03-" + "x"*30 + "\n")
with open(os.path.join(root, "hasla_do_kont.txt"), "w") as f: f.write("bank: hunter2\n")
with open(os.path.join(root, "deploy_config.yaml"), "w") as f: f.write("token: ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8" + "\n")
count = sum(len(fs) for _,_,fs in os.walk(root))
print(root, "files:", count)
