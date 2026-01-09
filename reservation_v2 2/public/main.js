(function(){
  const toast = document.getElementById('toast');
  function showToast(msg){
    toast.textContent = msg;
    toast.hidden = false;
    setTimeout(()=>{ toast.hidden = true; }, 2000);
  }

  // 성공 토스트
  const flag = (window.__SUCCESS__ || '').toString();
  if (flag === 'true') showToast('신청 완료!');
  else if (flag === 'pay') showToast('신청 완료! 식별코드를 확인하세요.');
  else if (flag === 'dup') showToast('이미 신청한 항목입니다.');
  else if (flag === 'invalid') showToast('필수 입력값을 확인하세요.');
  else if (flag === 'error') showToast('오류가 발생했습니다.');

  // 신청료 이벤트: 식별코드 모달
  const payCode = (window.__PAY_CODE__ || '').toString().trim();
  const codeModal = document.getElementById('codeModal');
  const closeCode = document.getElementById('closeCode');
  const copyBtn = document.getElementById('copyPayCode');
  if (flag === 'pay' && payCode && codeModal?.showModal) {
    // code text is already server-rendered
    codeModal.showModal();
  }
  closeCode?.addEventListener('click', ()=> {
    codeModal.close();
    // remove query params (code should not remain in the URL)
    window.location.href = '/';
  });
  copyBtn?.addEventListener('click', async ()=> {
    try {
      await navigator.clipboard.writeText(payCode);
      showToast('식별코드가 복사되었습니다.');
    } catch (e) {
      // fallback
      const el = document.getElementById('payCodeText');
      const range = document.createRange();
      range.selectNodeContents(el);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      showToast('식별코드를 선택했습니다. 복사(Cmd/Ctrl+C)해주세요.');
    }
  });

  const modal = document.getElementById('applyModal');
  const closeBtn = document.getElementById('closeApply');
  document.querySelectorAll('.btn-apply').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.id;
      document.getElementById('eventIdInput').value = id;
      modal.showModal();
    });
  });
  closeBtn?.addEventListener('click', ()=> modal.close());
})();