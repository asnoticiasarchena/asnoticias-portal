import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

export async function testNotificationPolicy(pool) {
  const off={email:false,push:false,instagram_story:false};
  const cases=[
    ['basic', {editorialDistribution:'basic',publicationChannels:off},false,false,true],
    ['basic_no_feed', {editorialDistribution:'basic_no_feed',publicationChannels:off},false,false,true],
    ['normal', {editorialDistribution:'normal',publicationChannels:off},false,false,true],
    ['featured', {editorialDistribution:'featured_feed',publicationChannels:off},true,false,true],
    ['breaking', {publicationChannels:off},true,true,true],
    ['silent wins over flags', {editorialDistribution:'portal_only_no_notifications',publicationChannels:{email:true,push:true}},true,true,false],
    ['completed normal audit', {distributionAudit:{status:'completed',decision:'normal'},publicationChannels:off},false,false,true],
    ['completed featured audit', {distributionAudit:{status:'completed',decision:'featured'},publicationChannels:off},false,false,true],
    ['completed silent audit', {distributionAudit:{status:'completed',decision:'silent'},publicationChannels:{email:true,push:true}},false,false,false],
    ['archived audit', {distributionAudit:{status:'completed',decision:'archive'}},false,false,false],
    ['pending audit', {distributionAudit:{status:'pending'},publicationChannels:{email:true,push:true}},true,true,false],
    ['running audit', {distributionAudit:{status:'running'}},false,false,false],
    ['pending classification', {publicationClassification:{pendingReachAudit:true}},true,true,false],
    ['manual silent', {manualPublicationMode:'portal_only_immediate'},false,false,false],
    ['legacy muted', {publicationChannels:off},false,false,false],
    ['review is not muted', {publicationMode:'review',publicationChannels:off},false,false,true],
    ['social not notification opt-out', {publicationChannels:{...off,instagram_story:true}},false,false,true],
    ['no preferences', null,false,false,true],
    ['malformed legacy channels', {publicationChannels:[]},false,false,true],
  ];
  for(const [name,meta,featured,breaking,expected] of cases){
    const {rows}=await pool.query('select public.asnoticias_post_notifications_enabled($1::jsonb,$2,$3) as enabled',[JSON.stringify(meta),featured,breaking]);
    assert.equal(rows[0].enabled,expected,name);
  }
  await pool.query(`create temporary table notification_policy_test (editorial_meta jsonb,is_featured boolean,is_breaking boolean,status public.post_status) on commit drop;
    create trigger normalize before insert or update on notification_policy_test for each row execute function public.normalize_post_notification_channels()`);
  await pool.query(`insert into notification_policy_test values ('{"editorialDistribution":"basic_no_feed","publicationChannels":{"email":false,"push":false,"instagram_feed":false,"instagram_story":true},"primaryUrl":"https://example.org/source"}',false,false,'draft')`);
  let meta=(await pool.query('select editorial_meta from notification_policy_test')).rows[0].editorial_meta;
  assert.deepEqual(meta.publicationChannels,{email:true,push:true,instagram_feed:false,instagram_story:true});
  assert.equal(meta.primaryUrl,'https://example.org/source');
  await pool.query(`update notification_policy_test set status='published',editorial_meta=jsonb_set(editorial_meta,'{editorialDistribution}','"portal_only_no_notifications"')`);
  meta=(await pool.query('select editorial_meta from notification_policy_test')).rows[0].editorial_meta;
  assert.equal(meta.publicationChannels.email,false);assert.equal(meta.publicationChannels.push,false);
  await pool.query(`update notification_policy_test set editorial_meta=jsonb_set(editorial_meta,'{editorialDistribution}','"normal"')`);
  meta=(await pool.query('select editorial_meta from notification_policy_test')).rows[0].editorial_meta;
  assert.equal(meta.publicationChannels.email,true);assert.equal(meta.publicationChannels.push,true);
  return {policyCases:cases.length,triggerCases:3};
}

export function testAutomationChannels(file) {
  const source=fs.readFileSync(file,'utf8');
  // Evaluate only the pure channel builders, never the automation's entry point.
  const constants=source.slice(source.indexOf('const ALL_CHANNELS ='),source.indexOf('const SOCIAL_PLATFORM_BY_CHANNEL ='));
  const builders=source.slice(source.indexOf('function emptyChannels()'),source.indexOf('function text(value)'));
  const context=vm.createContext({});
  vm.runInContext(constants+builders+';globalThis.channelsForTest=channelsForDecision;',context);
  for(const level of ['basic','normal','featured','breaking']){
    const channels=context.channelsForTest(level);
    assert.equal(channels.email,true,level+' email');assert.equal(channels.push,true,level+' push');
    assert.equal(channels.instagram_feed,['featured','breaking'].includes(level),level+' feed unchanged');
  }
  for(const level of ['silent','archive'])assert(Object.values(context.channelsForTest(level)).every(value=>value===false));
  assert(!source.includes('sin push y sin email'));assert(!source.includes('sin push ni email'));
  return {automationCases:6};
}
