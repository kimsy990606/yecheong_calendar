(function(){
  const addModal = document.getElementById('addModal');
  const listModal = document.getElementById('listModal');
  const listBody = document.getElementById('listBody');
  const openAdd = document.getElementById('openAdd');
  const closeAdd = document.getElementById('closeAdd');
  const closeList = document.getElementById('closeList');

  openAdd?.addEventListener('click', ()=> addModal.showModal());
  closeAdd?.addEventListener('click', ()=> addModal.close());
  closeList?.addEventListener('click', ()=> listModal.close());

  // 신청료 토글 UI (있음/없음)
  const feeAmount = document.getElementById('feeAmount');
  function syncFeeUI(){
    const selected = document.querySelector('input[name="payment_required"]:checked')?.value;
    const hasFee = String(selected) === 'true';
    if (feeAmount) {
      feeAmount.disabled = !hasFee;
      if (!hasFee) feeAmount.value = '';
    }
  }
  document.querySelectorAll('input[name="payment_required"]').forEach(r => {
    r.addEventListener('change', syncFeeUI);
  });
  syncFeeUI();

  let currentEventId = null;
  let currentYesarang = '';

  async function loadRegistrations(eventId, yesarang){
    currentEventId = eventId;
    currentYesarang = (yesarang || '').trim();
    const qs = new URLSearchParams();
    qs.set('event_id', eventId);
    if (currentYesarang) qs.set('yesarang', currentYesarang);
    const res = await fetch(`/admin/registrations?${qs.toString()}`);
    const html = await res.text();
    listBody.innerHTML = html;
    attachRegistrationsHandlers();
  }

  function attachRegistrationsHandlers(){
    // Filter button
    const filterBtn = document.getElementById('filterYesarangBtn');
    filterBtn?.addEventListener('click', async () => {
      const current = (filterBtn.dataset.current || '').trim();
      const input = prompt('조회할 예사랑 이름을 입력하세요.\n- 부분검색 가능\n- 띄어쓰기는 자동으로 무시됩니다\n(빈칸이면 전체)', current);
      const next = (input || '').trim();
      await loadRegistrations(currentEventId, next);
    });

    // Upload CSV/XLSX
    const uploadForm = document.getElementById('csvUploadForm');
    uploadForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const formData = new FormData(uploadForm);
      try {
        const res = await fetch(`/admin/registrations/upload?event_id=${encodeURIComponent(currentEventId)}`, {
          method: 'POST',
          body: formData,
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json || !json.ok) {
          if (json?.error === 'payment_not_required') {
            alert('이 이벤트는 신청료가 없는 이벤트라 납부 체크를 할 수 없습니다.');
            return;
          }
          alert('업로드 실패: 파일 형식/내용을 확인해주세요.');
          return;
        }
        const unknown = Array.isArray(json.unknown_codes) ? json.unknown_codes.length : 0;
        const msg = `코드 ${json.codes_found}개 발견 / 매칭 ${json.matched}개 (신규 납부 ${json.newly_paid}명)\n미매칭 코드: ${unknown}개`;
        alert(msg);
        await loadRegistrations(currentEventId, currentYesarang);
      } catch (err) {
        alert('업로드 중 오류가 발생했습니다.');
      }
    });
  }

  // 명단 확인
  document.querySelectorAll('.btn-list').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      listBody.innerHTML = '<p class="muted">불러오는 중...</p>';
      listModal.showModal();
      try {
        await loadRegistrations(id, '');
      } catch (e) {
        listBody.innerHTML = '<p class="muted">불러오기에 실패했습니다.</p>';
      }
    });
  });

  // 삭제
  document.querySelectorAll('.btn-del').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm('정말 삭제할까요? (연결된 신청도 함께 삭제되도록 DB에서 ON DELETE CASCADE 권장)')) return;
      const id = btn.dataset.id;
      try {
        const res = await fetch(`/admin/delete/${encodeURIComponent(id)}`, { method: 'POST' });
        if (res.ok) location.reload();
        else alert('삭제 실패: 외래키 제약이나 서버 오류일 수 있어요.');
      } catch (e) {
        alert('삭제 중 오류');
      }
    });
  });
})();