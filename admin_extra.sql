-- ============================================================
-- GUIGUI — إضافات لتمكين لوحة الأدمن الموسّعة (اختيارى، شغّله مرة واحدة)
-- لا يعدّل شيئًا موجودًا — فقط يضيف صلاحيات SELECT للأدمن على الدردشات
-- حتى يستطيع مشاهدة/تعديل/حذف رسائل كل المستخدمين والمجموعات.
-- ============================================================

-- الرسائل الخاصة: يقرأها المرسل/المستقبل + الأدمن
drop policy if exists p_msg_select on public.messages;
create policy p_msg_select on public.messages for select
  using (auth.uid() = sender_id or auth.uid() = receiver_id
         or public.has_role(auth.uid(),'admin'));

-- السماح للأدمن بتعديل محتوى الرسائل الخاصة
drop policy if exists p_msg_update_admin on public.messages;
create policy p_msg_update_admin on public.messages for update
  using (public.has_role(auth.uid(),'admin'))
  with check (public.has_role(auth.uid(),'admin'));

-- رسائل المجموعات: أعضاء المجموعة + الأدمن
drop policy if exists p_gmsg_select on public.group_messages;
create policy p_gmsg_select on public.group_messages for select
  using (
    exists (select 1 from public.group_members
            where group_id = group_messages.group_id and user_id = auth.uid())
    or public.has_role(auth.uid(),'admin')
  );

-- السماح للأدمن بتعديل رسائل المجموعات
drop policy if exists p_gmsg_update_admin on public.group_messages;
create policy p_gmsg_update_admin on public.group_messages for update
  using (public.has_role(auth.uid(),'admin'))
  with check (public.has_role(auth.uid(),'admin'));

-- المجموعات: السماح للأدمن بإعادة التسمية والحذف
drop policy if exists p_groups_update_admin on public.groups;
create policy p_groups_update_admin on public.groups for update
  using (public.has_role(auth.uid(),'admin'))
  with check (public.has_role(auth.uid(),'admin'));

-- group_members: السماح للأدمن بإزالة أى عضو
drop policy if exists p_gm_delete_admin on public.group_members;
create policy p_gm_delete_admin on public.group_members for delete
  using (auth.uid() = user_id or public.has_role(auth.uid(),'admin'));

-- profiles: منح UPDATE للأدمن (لتعديل الاسم/النبذة/الحظر عبر bio) — موجود أصلًا،
-- نضيف صراحةً DELETE للأدمن على profiles إن أردت حذف السجل:
drop policy if exists p_profiles_delete_admin on public.profiles;
create policy p_profiles_delete_admin on public.profiles for delete
  using (public.has_role(auth.uid(),'admin'));

-- إعطاء الأدمن UPDATE على أعمدة UPDATE يحتاجها فى الجداول الحالية:
grant update on public.messages to authenticated;
grant update on public.group_messages to authenticated;
grant update on public.groups to authenticated;
grant delete on public.group_members to authenticated;

-- تم ✅
