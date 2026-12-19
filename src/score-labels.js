const labels = {
	ja: {
		provisional: '暫定スコア', unresolved: '未確認',
		save: 'スコアを保存', compare: '以前のスコアと比較',
		invalid: '同じドメイン・同じ採点バージョンの過去のスコアファイル（64 KiB 以下）を選んでください。',
		incomparable: '比較には、メールの利用形態が同じで、すべての項目を自動で確認した結果が必要です。',
		change: '得点の変化', unchanged: '減点内容に変化はありません。',
		historyHint: '過去のスコアとこの端末で比較します。ファイルは送信されません。'
	},
	en: {
		provisional: 'Provisional', unresolved: 'Unverified',
		save: 'Save score', compare: 'Compare earlier score',
		invalid: 'Select an earlier score file for this domain and scoring version (max 64 KiB).',
		incomparable: 'Both scores must use the same mail profile and complete, automatically collected evidence.',
		change: 'Change', unchanged: 'No deductions changed.',
		historyHint: 'Compare locally with a previous score file. Files are not uploaded.'
	},
	es: {
		provisional: 'Provisional', unresolved: 'Sin verificar',
		save: 'Guardar puntuación', compare: 'Comparar con la anterior',
		invalid: 'Elige un archivo anterior del mismo dominio y versión de puntuación (máx. 64 KiB).',
		incomparable: 'Ambas puntuaciones deben usar el mismo perfil de correo y datos completos obtenidos automáticamente.',
		change: 'Cambio', unchanged: 'No cambiaron las deducciones.',
		historyHint: 'Compara con un archivo anterior en este dispositivo. Los archivos no se suben.'
	},
	de: {
		provisional: 'Vorläufig', unresolved: 'Ungeprüft',
		save: 'Punktzahl speichern', compare: 'Mit früherem Ergebnis vergleichen',
		invalid: 'Wähle eine frühere Ergebnisdatei für diese Domain und Bewertungsversion (max. 64 KiB).',
		incomparable: 'Beide Ergebnisse müssen dasselbe E-Mail-Profil und vollständige, automatisch erfasste Daten verwenden.',
		change: 'Änderung', unchanged: 'Die Punktabzüge sind unverändert.',
		historyHint: 'Vergleiche die Ergebnisse lokal mit einer früheren Datei. Es werden keine Dateien hochgeladen.'
	},
	ko: {
		provisional: '잠정 점수', unresolved: '미확인',
		save: '점수 저장', compare: '이전 점수와 비교',
		invalid: '도메인과 채점 버전이 같은 이전 점수 파일을 선택하세요(최대 64 KiB).',
		incomparable: '메일 프로필이 같고 모든 항목이 자동으로 확인된 결과만 비교할 수 있습니다.',
		change: '점수 변화', unchanged: '감점 내역에 변화가 없습니다.',
		historyHint: '이 기기에서 이전 점수와 비교합니다. 파일은 업로드되지 않습니다.'
	},
	vi: {
		provisional: 'Tạm tính', unresolved: 'Chưa xác minh',
		save: 'Lưu điểm', compare: 'So sánh với điểm trước',
		invalid: 'Chọn tệp điểm trước đây có cùng tên miền và phiên bản chấm điểm (tối đa 64 KiB).',
		incomparable: 'Hai kết quả phải có cùng cấu hình thư và đầy đủ dữ liệu thu thập tự động.',
		change: 'Thay đổi', unchanged: 'Các khoản trừ điểm không thay đổi.',
		historyHint: 'So sánh với tệp điểm trước ngay trên thiết bị này. Tệp sẽ không được tải lên.'
	},
	th: {
		provisional: 'คะแนนเบื้องต้น', unresolved: 'ยังไม่ยืนยัน',
		save: 'บันทึกคะแนน', compare: 'เทียบกับคะแนนครั้งก่อน',
		invalid: 'เลือกไฟล์คะแนนครั้งก่อนของโดเมนเดียวกันที่ใช้เกณฑ์ให้คะแนนเวอร์ชันเดียวกัน (ไม่เกิน 64 KiB)',
		incomparable: 'ผลทั้งสองต้องใช้โปรไฟล์อีเมลเดียวกันและมีข้อมูลที่รวบรวมโดยอัตโนมัติครบถ้วน',
		change: 'ผลต่าง', unchanged: 'รายการหักคะแนนไม่เปลี่ยนแปลง',
		historyHint: 'เปรียบเทียบกับไฟล์คะแนนครั้งก่อนในอุปกรณ์นี้โดยไม่อัปโหลดไฟล์'
	},
	km: {
		provisional: 'ពិន្ទុបណ្ដោះអាសន្ន', unresolved: 'មិនទាន់ផ្ទៀងផ្ទាត់',
		save: 'រក្សាទុកពិន្ទុ', compare: 'ប្រៀបធៀបនឹងពិន្ទុមុន',
		invalid: 'ជ្រើសឯកសារពិន្ទុមុនដែលមានដែន និងកំណែប្រព័ន្ធដាក់ពិន្ទុដូចគ្នា (អតិបរមា 64 KiB)។',
		incomparable: 'លទ្ធផលទាំងពីរត្រូវមានទម្រង់អ៊ីមែលដូចគ្នា និងទិន្នន័យពេញលេញដែលប្រមូលដោយស្វ័យប្រវត្តិ។',
		change: 'បម្រែបម្រួល', unchanged: 'ការដកពិន្ទុមិនប្រែប្រួលទេ។',
		historyHint: 'ប្រៀបធៀបនឹងឯកសារពិន្ទុមុននៅលើឧបករណ៍នេះ។ ឯកសារមិនត្រូវបានបង្ហោះទេ។'
	},
	my: {
		provisional: 'ယာယီရမှတ်', unresolved: 'အတည်မပြုရသေး',
		save: 'ရမှတ်သိမ်းရန်', compare: 'ယခင်ရမှတ်နှင့် နှိုင်းယှဉ်ရန်',
		invalid: 'ဒိုမိန်းနှင့် အမှတ်ပေးစနစ်ဗားရှင်း တူညီသော ယခင်ရမှတ်ဖိုင်ကို ရွေးပါ (အများဆုံး 64 KiB)။',
		incomparable: 'ရလဒ်နှစ်ခုစလုံးတွင် အီးမေးလ်ပရိုဖိုင် တူညီပြီး အလိုအလျောက် စုဆောင်းထားသော အချက်အလက် အပြည့်အစုံ ပါရမည်။',
		change: 'ပြောင်းလဲမှု', unchanged: 'အမှတ်နုတ်ယူမှု မပြောင်းလဲပါ။',
		historyHint: 'ယခင်ရမှတ်ဖိုင်နှင့် ဤစက်ပေါ်တွင် နှိုင်းယှဉ်ပါ။ ဖိုင်များကို အပ်လုဒ်မလုပ်ပါ။'
	},
	id: {
		provisional: 'Sementara', unresolved: 'Belum diverifikasi',
		save: 'Simpan skor', compare: 'Bandingkan skor sebelumnya',
		invalid: 'Pilih berkas skor sebelumnya dengan domain dan versi penilaian yang sama (maks. 64 KiB).',
		incomparable: 'Kedua hasil harus memakai profil email yang sama dan data lengkap yang dikumpulkan secara otomatis.',
		change: 'Perubahan', unchanged: 'Tidak ada perubahan pada pengurangan poin.',
		historyHint: 'Bandingkan dengan berkas skor sebelumnya di perangkat ini. Berkas tidak diunggah.'
	},
	et: {
		provisional: 'Esialgne', unresolved: 'Kontrollimata',
		save: 'Salvesta tulemus', compare: 'Võrdle varasema tulemusega',
		invalid: 'Vali sama domeeni ja hindamisversiooni varasem tulemuste fail (kuni 64 KiB).',
		incomparable: 'Mõlemal tulemusel peab olema sama meiliprofiil ja kõik andmed peavad olema kogutud automaatselt.',
		change: 'Muutus', unchanged: 'Punktide mahaarvamine ei muutunud.',
		historyHint: 'Võrdle varasema tulemuste failiga selles seadmes. Faile ei laadita üles.'
	},
	zh: {
		provisional: '暂定分数', unresolved: '未验证',
		save: '保存评分', compare: '与之前的评分比较',
		invalid: '请选择域名和评分版本相同的历史评分文件（最大 64 KiB）。',
		incomparable: '两次评分必须使用相同的邮件配置类型，且数据完整并全部由系统自动采集。',
		change: '分数变化', unchanged: '扣分项没有变化。',
		historyHint: '在本机与之前的评分文件比较。文件不会上传。'
	},
	ru: {
		provisional: 'Предварительно', unresolved: 'Не проверено',
		save: 'Сохранить оценку', compare: 'Сравнить с прошлой оценкой',
		invalid: 'Выберите файл предыдущей оценки для того же домена и версии расчёта (до 64 KiB).',
		incomparable: 'Для сравнения нужен одинаковый почтовый профиль и полный набор автоматически собранных данных в обоих файлах.',
		change: 'Изменение', unchanged: 'Вычеты баллов не изменились.',
		historyHint: 'Сравнение с предыдущей оценкой выполняется на вашем устройстве. Файлы не отправляются на сервер.'
	},
	bn: {
		provisional: 'প্রাথমিক স্কোর', unresolved: 'যাচাই হয়নি',
		save: 'স্কোর সংরক্ষণ করুন', compare: 'আগের স্কোরের সঙ্গে তুলনা করুন',
		invalid: 'একই ডোমেন ও স্কোরিং সংস্করণের আগের স্কোর ফাইলটি বেছে নিন (সর্বোচ্চ 64 KiB)।',
		incomparable: 'দুটি ফলাফলের মেইল প্রোফাইল একই হতে হবে এবং সব তথ্য স্বয়ংক্রিয়ভাবে সংগ্রহ করা থাকতে হবে।',
		change: 'পরিবর্তন', unchanged: 'কাটা নম্বরে কোনো পরিবর্তন নেই।',
		historyHint: 'এই ডিভাইসেই আগের স্কোর ফাইলের সঙ্গে তুলনা করুন। ফাইল আপলোড করা হয় না।'
	}
};

export function scoreLabels(lang) {
	return Object.hasOwn(labels, lang) ? labels[lang] : labels.en;
}
