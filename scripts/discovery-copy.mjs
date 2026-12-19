// Titles and explanations for the public tools, keyed by interface language.
export const copy = {
	"ja": {
		"title": "DMARC・SPF・DKIMの無料診断",
		"description": "ドメイン名からメール認証と受信時の暗号化設定を診断します。MTA-STSのモード、DANE、公開DNSの矛盾と減点理由を確認できます。",
		"question": "何を確認できますか？",
		"checks": "送信側はSPF・DKIM・DMARC、受信側はMTA-STSとDANEを確認します。100点でも未確認の項目が残る場合があります。",
		"reports": "メール1通の認証結果を調べるには、受信したメールのヘッダーを開きます。期間ごとの集計はDMARCならXML、TLS-RPTならJSONを選んでください。",
		"tlsTitle": "TLS-RPTレポートを解析",
		"requireJs": "解析にはJavaScriptが必要です。"
	},
	"en": {
		"title": "Free DMARC, SPF and DKIM checker",
		"description": "Check a domain’s email authentication, MTA-STS mode and DANE coverage. Review conflicting DNS records and see what changed the score.",
		"question": "What does this check tell me?",
		"checks": "Review SPF, DKIM and DMARC for outgoing mail, then MTA-STS and DANE for incoming mail. Even a score of 100 can have unverified checks.",
		"reports": "For one message, open the received email’s headers. For trends over time, use a DMARC aggregate report in XML or a TLS report in JSON.",
		"tlsTitle": "Read a TLS-RPT report",
		"requireJs": "Enable JavaScript to run the analysis."
	},
	"es": {
		"title": "Comprobador gratuito de DMARC, SPF y DKIM",
		"description": "Comprueba la autenticación del correo, el modo de MTA-STS y la cobertura de DANE. Identifica conflictos en el DNS y cómo afectan a la puntuación.",
		"question": "¿Qué indica el resultado?",
		"checks": "Revisa SPF, DKIM y DMARC para el correo saliente y MTA-STS y DANE para el entrante. Incluso con 100 puntos puede haber datos sin verificar.",
		"reports": "Para revisar un mensaje concreto, abre sus encabezados. Para ver datos de un período, elige un informe agregado DMARC en XML o un informe TLS en JSON.",
		"tlsTitle": "Leer un informe TLS-RPT",
		"requireJs": "Activa JavaScript para ejecutar el análisis."
	},
	"de": {
		"title": "DMARC, SPF und DKIM kostenlos prüfen",
		"description": "Prüfe die E-Mail-Authentifizierung, den MTA-STS-Modus und die DANE-Abdeckung. Sieh, welche DNS-Einträge einander widersprechen und wie sich das auf die Punktzahl auswirkt.",
		"question": "Was sagt das Ergebnis aus?",
		"checks": "Prüfe SPF, DKIM und DMARC für ausgehende E-Mails sowie MTA-STS und DANE für eingehende E-Mails. Auch bei 100 Punkten können einzelne Prüfungen offen sein.",
		"reports": "Für eine einzelne E-Mail kannst du die Kopfzeilen prüfen. Für einen ganzen Zeitraum eignen sich DMARC-Sammelberichte im XML-Format oder TLS-Berichte im JSON-Format.",
		"tlsTitle": "TLS-RPT-Bericht lesen",
		"requireJs": "Aktiviere JavaScript für die Analyse."
	},
	"ko": {
		"title": "무료 DMARC, SPF, DKIM 검사",
		"description": "도메인의 이메일 인증 설정과 MTA-STS 모드, DANE 적용 범위를 확인하세요. DNS 레코드의 충돌과 감점 이유를 볼 수 있습니다.",
		"question": "어떤 내용을 확인할 수 있나요?",
		"checks": "발신 메일은 SPF, DKIM, DMARC를, 수신 메일은 MTA-STS와 DANE를 확인합니다. 100점이어도 미확인 항목이 있을 수 있습니다.",
		"reports": "메일 한 통의 인증 결과는 받은 메일의 헤더에서 확인하세요. 기간별 통계는 DMARC 집계 보고서(XML)나 TLS 보고서(JSON)를 선택하세요.",
		"tlsTitle": "TLS-RPT 보고서 분석",
		"requireJs": "분석하려면 자바스크립트를 켜세요."
	},
	"vi": {
		"title": "Kiểm tra DMARC, SPF và DKIM miễn phí",
		"description": "Kiểm tra xác thực email, chế độ MTA-STS và phạm vi áp dụng DANE của tên miền. Xem bản ghi DNS nào mâu thuẫn và lý do bị trừ điểm.",
		"question": "Kết quả cho biết điều gì?",
		"checks": "Kiểm tra SPF, DKIM và DMARC cho thư đi, MTA-STS và DANE cho thư đến. Dù đạt 100 điểm, vẫn có thể có mục chưa xác minh.",
		"reports": "Để xem kết quả của một thư, hãy mở phần đầu của thư đã nhận. Để xem số liệu theo kỳ, chọn báo cáo DMARC tổng hợp dạng XML hoặc báo cáo TLS dạng JSON.",
		"tlsTitle": "Đọc báo cáo TLS-RPT",
		"requireJs": "Bật JavaScript để phân tích."
	},
	"th": {
		"title": "ตรวจสอบ DMARC, SPF และ DKIM ฟรี",
		"description": "ตรวจสอบการยืนยันตัวตนอีเมล โหมด MTA-STS และความครอบคลุมของ DANE ดูระเบียน DNS ที่ขัดแย้งกันและเหตุผลที่ถูกหักคะแนน",
		"question": "ผลการตรวจสอบบอกอะไรบ้าง",
		"checks": "ตรวจสอบ SPF, DKIM และ DMARC สำหรับอีเมลขาออก รวมถึง MTA-STS และ DANE สำหรับอีเมลขาเข้า แม้ได้ 100 คะแนนก็อาจมีบางรายการที่ยังยืนยันไม่ได้",
		"reports": "หากต้องการดูผลของอีเมลฉบับเดียว ให้เปิดส่วนหัวของอีเมลที่ได้รับ หากต้องการดูสถิติรายช่วงเวลา ให้เลือกรายงานสรุป DMARC แบบ XML หรือรายงาน TLS แบบ JSON",
		"tlsTitle": "อ่านรายงาน TLS-RPT",
		"requireJs": "เปิดใช้ JavaScript เพื่อวิเคราะห์"
	},
	"km": {
		"title": "ពិនិត្យ DMARC, SPF និង DKIM ដោយឥតគិតថ្លៃ",
		"description": "ពិនិត្យការផ្ទៀងផ្ទាត់អ៊ីមែល របៀប MTA-STS និងវិសាលភាព DANE។ មើលកំណត់ត្រា DNS ដែលផ្ទុយគ្នា និងមូលហេតុនៃការដកពិន្ទុ។",
		"question": "លទ្ធផលនេះបង្ហាញអ្វីខ្លះ?",
		"checks": "ពិនិត្យ SPF, DKIM និង DMARC សម្រាប់សារចេញ ព្រមទាំង MTA-STS និង DANE សម្រាប់សារចូល។ ទោះទទួលបាន ១០០ ពិន្ទុក៏ដោយ ធាតុខ្លះអាចមិនទាន់បានផ្ទៀងផ្ទាត់។",
		"reports": "ចំពោះសារមួយ សូមបើកបឋមកថាអ៊ីមែលដែលបានទទួល។ សម្រាប់ស្ថិតិតាមរយៈពេល សូមជ្រើសរបាយការណ៍សរុប DMARC ជា XML ឬរបាយការណ៍ TLS ជា JSON។",
		"tlsTitle": "អានរបាយការណ៍ TLS-RPT",
		"requireJs": "បើក JavaScript ដើម្បីវិភាគ។"
	},
	"my": {
		"title": "DMARC၊ SPF နှင့် DKIM ကို အခမဲ့စစ်ဆေးရန်",
		"description": "ဒိုမိန်း၏ အီးမေးလ်အတည်ပြုမှု၊ MTA-STS မုဒ်နှင့် DANE အကျုံးဝင်မှုကို စစ်ဆေးပါ။ ကွဲလွဲနေသော DNS မှတ်တမ်းများနှင့် အမှတ်လျှော့ရသည့်အကြောင်းကို ကြည့်နိုင်ပါသည်။",
		"question": "ရလဒ်က ဘာကို ဖော်ပြသလဲ။",
		"checks": "အထွက်စာအတွက် SPF၊ DKIM နှင့် DMARC ကို စစ်ဆေးပြီး အဝင်စာအတွက် MTA-STS နှင့် DANE ကို စစ်ဆေးသည်။ အမှတ် ၁၀၀ ရလျှင်ပင် အတည်မပြုရသေးသော အချက်များ ရှိနိုင်သည်။",
		"reports": "အီးမေးလ်တစ်စောင်ကို စစ်ရန် လက်ခံရရှိသောစာ၏ ခေါင်းစီးကို ဖွင့်ပါ။ ကာလအလိုက် စာရင်းကို ကြည့်ရန် DMARC အနှစ်ချုပ် XML သို့မဟုတ် TLS အစီရင်ခံစာ JSON ကို ရွေးပါ။",
		"tlsTitle": "TLS-RPT အစီရင်ခံစာ ဖတ်ရန်",
		"requireJs": "စစ်ဆေးရန် JavaScript ကို ဖွင့်ပါ။"
	},
	"id": {
		"title": "Cek DMARC, SPF, dan DKIM gratis",
		"description": "Periksa autentikasi email, mode MTA-STS, dan cakupan DANE pada domain Anda. Lihat data DNS yang bertentangan dan alasan pengurangan skor.",
		"question": "Apa arti hasil ini?",
		"checks": "Periksa SPF, DKIM, dan DMARC untuk email keluar, serta MTA-STS dan DANE untuk email masuk. Skor 100 masih bisa mencakup hal yang belum terverifikasi.",
		"reports": "Untuk satu pesan, buka header email yang diterima. Untuk statistik per periode, pilih laporan agregat DMARC dalam XML atau laporan TLS dalam JSON.",
		"tlsTitle": "Baca laporan TLS-RPT",
		"requireJs": "Aktifkan JavaScript untuk menjalankan analisis."
	},
	"et": {
		"title": "Tasuta DMARC-i, SPF-i ja DKIM-i kontroll",
		"description": "Kontrolli domeeni e-posti autentimist, MTA-STS-i režiimi ja DANE ulatust. Vaata vastuolulisi DNS-kirjeid ja punktide vähendamise põhjusi.",
		"question": "Mida tulemus näitab?",
		"checks": "Väljuva posti puhul kontrollitakse SPF-i, DKIM-i ja DMARC-i ning saabuva posti puhul MTA-STS-i ja DANE-t. Ka 100 punkti korral võib mõni näitaja olla kinnitamata.",
		"reports": "Ühe kirja kontrollimiseks ava saabunud kirja päised. Perioodi ülevaateks vali DMARC-i koondaruanne XML-vormingus või TLS-i aruanne JSON-vormingus.",
		"tlsTitle": "Loe TLS-RPT aruannet",
		"requireJs": "Analüüsiks luba JavaScript."
	},
	"zh": {
		"title": "免费检查 DMARC、SPF 和 DKIM",
		"description": "检查域名的邮件身份验证设置、MTA-STS 模式和 DANE 覆盖范围。查看相互冲突的 DNS 记录和扣分原因。",
		"question": "检查结果能说明什么？",
		"checks": "发件时关注 SPF、DKIM 和 DMARC，收件时关注 MTA-STS 和 DANE。即使得到 100 分，也可能有尚未验证的项目。",
		"reports": "要查看单封邮件的验证结果，请打开收到的邮件标头。要了解某段时间的汇总情况，请选择 XML 格式的 DMARC 汇总报告或 JSON 格式的 TLS 报告。",
		"tlsTitle": "解读 TLS-RPT 报告",
		"requireJs": "请启用 JavaScript 以进行分析。"
	},
	"ru": {
		"title": "Бесплатная проверка DMARC, SPF и DKIM",
		"description": "Проверьте аутентификацию почты, режим MTA-STS и охват DANE для домена. Узнайте, какие записи DNS противоречат друг другу и за что сняты баллы.",
		"question": "Что показывает результат?",
		"checks": "Для исходящей почты проверяются SPF, DKIM и DMARC, для входящей — MTA-STS и DANE. Даже при 100 баллах некоторые данные могут оставаться неподтверждёнными.",
		"reports": "Чтобы проверить одно письмо, откройте его заголовки. Для статистики за период выберите сводный отчёт DMARC в формате XML или отчёт TLS в формате JSON.",
		"tlsTitle": "Чтение отчёта TLS-RPT",
		"requireJs": "Для анализа включите JavaScript."
	},
	"bn": {
		"title": "বিনামূল্যে DMARC, SPF ও DKIM যাচাই",
		"description": "ডোমেইনের ইমেইল প্রমাণীকরণ, MTA-STS মোড ও DANE-এর আওতা যাচাই করুন। পরস্পরবিরোধী DNS রেকর্ড আর নম্বর কাটার কারণ দেখুন।",
		"question": "ফলাফল থেকে কী জানা যায়?",
		"checks": "বহির্গামী ইমেইলের জন্য SPF, DKIM ও DMARC এবং আগত ইমেইলের জন্য MTA-STS ও DANE যাচাই করা হয়। ১০০ নম্বর পেলেও কিছু বিষয় অযাচাইকৃত থাকতে পারে।",
		"reports": "একটি ইমেইল যাচাই করতে প্রাপ্ত মেইলের হেডার খুলুন। নির্দিষ্ট সময়ের পরিসংখ্যান দেখতে XML ফরম্যাটের DMARC সমষ্টিগত রিপোর্ট অথবা JSON ফরম্যাটের TLS রিপোর্ট বেছে নিন।",
		"tlsTitle": "TLS-RPT রিপোর্ট পড়ুন",
		"requireJs": "বিশ্লেষণের জন্য JavaScript চালু করুন।"
	}
};
