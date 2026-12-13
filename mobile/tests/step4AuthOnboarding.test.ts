import assert from 'node:assert/strict';
import {
  GOA_LOCALITIES_SEED,
  buildLocalitySnapshot,
  updateUserProfileSchema,
} from "../src/shared";

console.log('--- RUNNING STEP 4 AUTH, LOCALITY & PROFILE TESTS ---');

// 1. Verify cascading Goa hierarchy filtering (Country -> State -> District -> Taluka -> Village -> Ward)
{
  const states = GOA_LOCALITIES_SEED.filter((n) => n.level === 'state' && n.parentId === 'loc_in');
  assert.equal(states.length, 1);
  assert.equal(states[0]?.id, 'loc_in_ga');

  const districts = GOA_LOCALITIES_SEED.filter(
    (n) => n.level === 'district' && n.parentId === 'loc_in_ga'
  );
  assert.equal(districts.length, 3);

  const northTalukas = GOA_LOCALITIES_SEED.filter(
    (n) => n.level === 'taluka' && n.parentId === 'loc_in_ga_ng'
  );
  const southTalukas = GOA_LOCALITIES_SEED.filter(
    (n) => n.level === 'taluka' && n.parentId === 'loc_in_ga_sg'
  );
  const kushavatiTalukas = GOA_LOCALITIES_SEED.filter(
    (n) => n.level === 'taluka' && n.parentId === 'loc_in_ga_kv'
  );
  assert.equal(northTalukas.length, 5);
  assert.equal(southTalukas.length, 3);
  assert.equal(kushavatiTalukas.length, 4);
  assert.ok(southTalukas.some((t) => t.id === 'loc_in_ga_sg_ponda' && t.name === 'Ponda'));

  const bardezTowns = GOA_LOCALITIES_SEED.filter(
    (n) => n.level === 'city_village' && n.parentId === 'loc_in_ga_ng_bardez'
  );
  assert.ok(bardezTowns.length >= 30, `Expected full Bardez roster, got ${bardezTowns.length}`);
  assert.ok(bardezTowns.some((t) => t.name === 'Mapusa'));
  assert.ok(bardezTowns.some((t) => t.name === 'Calangute'));
  assert.ok(bardezTowns.some((t) => t.name === 'Candolim'));
  assert.ok(bardezTowns.some((t) => t.name === 'Saligao'));

  for (const taluka of [...northTalukas, ...southTalukas, ...kushavatiTalukas]) {
    const places = GOA_LOCALITIES_SEED.filter(
      (n) => n.level === 'city_village' && n.parentId === taluka.id
    );
    assert.ok(
      places.length >= 10,
      `Expected complete village list for ${taluka.name}, got ${places.length}`
    );
  }

  const panajiWards = GOA_LOCALITIES_SEED.filter(
    (n) => n.level === 'ward' && n.parentId === 'loc_in_ga_ng_tiswadi_panaji'
  );
  assert.ok(panajiWards.some((w) => w.name === 'Altinho'));
  const margaoWards = GOA_LOCALITIES_SEED.filter(
    (n) => n.level === 'ward' && n.parentId === 'loc_in_ga_sg_salcete_margao'
  );
  assert.ok(margaoWards.length >= 4);
  console.log('PASS 1: Goa cascading locality tree verified (3 districts, 12 talukas, full villages, wards)');
}

// 2. Verify locality snapshot never exposes coordinates or street addresses
{
  const byId = new Map(GOA_LOCALITIES_SEED.map((n) => [n.id, n]));
  const margao = byId.get('loc_in_ga_sg_salcete_margao');
  assert.ok(margao);
  const snap = buildLocalitySnapshot(margao, byId);
  assert.deepEqual(Object.keys(snap).sort(), [
    'districtName',
    'id',
    'level',
    'name',
    'stateName',
    'talukaName',
  ]);
  assert.equal(snap.districtName, 'South Goa');
  assert.equal(snap.talukaName, 'Salcete');
  console.log('PASS 2: Public locality snapshot privacy verified');
}

// 3. Verify profile update validation rules
{
  const badShortName = updateUserProfileSchema.safeParse({
    displayName: 'A',
    bio: '',
    homeLocalityId: 'loc_in_ga_ng_tiswadi_panaji',
  });
  assert.equal(badShortName.success, false);

  const validProfile = updateUserProfileSchema.safeParse({
    displayName: 'Rohan Naik',
    bio: 'Living in Panaji',
    homeLocalityId: 'loc_in_ga_ng_tiswadi_panaji',
    preferredLanguage: 'en',
  });
  assert.equal(validProfile.success, true);
  console.log('PASS 3: Profile Zod validation verified');
}
