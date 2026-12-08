async function loadCenterDoctors(centerId: string) {
  const list = el('doctorList');
  list.textContent = 'جاري تحميل أطباء المركز...';
  const { data: doctors, error } = await db
    .from('center_doctors')
    .select(
      'id,center_id,profile_id,full_name,specialty,qualification,experience_years,consultation_fee,bio,photo_url,is_active,profiles!center_doctors_profile_id_fkey(role,approval_status)',
    )
    .eq('center_id', centerId)
    .eq('is_active', true)
    .order('full_name')
    .overrideTypes<DirectoryCenterDoctor[], { merge: false }>();
  if (error) {
    list.textContent = 'تعذر تحميل أطباء المركز: ' + error.message;
    return;
  }
  if (!doctors?.length) {
    list.textContent = 'لا يوجد أطباء نشطون في هذا المركز حالياً.';
    return;
  }
  const visible = doctors.filter(
    (d) =>
      d.profile_id && d.profiles?.role === 'doctor' && d.profiles?.approval_status === 'approved',
  );
  if (!visible.length) {
    list.textContent = 'لا يوجد أطباء معتمدون للعرض حالياً.';
    return;
  }
  list.innerHTML = '';
  for (const d of visible) {
    const item = document.createElement('article');
    item.className = 'doctor';
    item.dataset.name = normalizeSearch(d.full_name || '');
    item.dataset.specialty = normalizeSearch(d.specialty || '');
    const { toggle, details } = createDirectoryDoctorDetails(
      d.photo_url,
      d.full_name,
      d.specialty,
      'ضمن كادر المركز',
      d,
    );
    if (d.bio) {
      const p = document.createElement('p');
      p.className = 'muted';
      p.textContent = d.bio;
      details.append(p);
    }
    const book = document.createElement('button');
    book.type = 'button';
    book.textContent = 'اختيار الطبيب وطلب موعد';
    book.onclick = () => selectCenterDoctor(d);
    details.append(book);
    toggle.onclick = () => details.classList.toggle('hidden');
    item.append(toggle, details);
    list.append(item);
  }
  filterDoctors();
}
