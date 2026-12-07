-- =============================================================
-- SEED (not a migration): sample data for team development.
-- Run AFTER registering these users in the app:
--   amy@gmail.com, ben@gmail.com, cika@gmail.com
-- Safe to re-run: deletes previous seed data first.
-- =============================================================

-- ---------- resolve user ids ----------
create temp table seed_users as
select id, email from auth.users
where email in ('amy@gmail.com', 'ben@gmail.com', 'cika@gmail.com');

-- ---------- clean previous seed (keeps real user data) ----------
delete from public.post_comments where user_id in (select id from seed_users);
delete from public.post_likes where user_id in (select id from seed_users);
delete from public.post_photos where post_id in (
  select id from public.posts where author_id in (select id from seed_users)
);
delete from public.posts where author_id in (select id from seed_users);
-- Notifications are trigger-generated (friend requests, likes,
-- comments) — delete them too so re-running the seed doesn't
-- accumulate duplicates.
delete from public.notifications where user_id in (select id from seed_users);
delete from public.friends where user_id in (select id from seed_users);
delete from public.friend_requests where from_user in (select id from seed_users)
   or to_user in (select id from seed_users);
delete from public.transactions where user_id in (select id from seed_users);
delete from public.accounts where user_id in (select id from seed_users);

-- ---------- friendships: everyone friends with everyone ----------
insert into public.friends (user_id, friend_id)
select a.id, b.id from seed_users a, seed_users b
where a.id <> b.id;

-- ---------- accounts (opening balances = seeded wallet state) ----------
insert into public.accounts (user_id, name, account_type, opening_balance)
select id, 'Cash', 'cash', 120.00 from seed_users where email = 'amy@gmail.com';
insert into public.accounts (user_id, name, account_type, opening_balance)
select id, 'TNG eWallet', 'ewallet', 63.20 from seed_users where email = 'amy@gmail.com';
insert into public.accounts (user_id, name, account_type, opening_balance)
select id, 'Maybank', 'bank', 1250.00 from seed_users where email = 'amy@gmail.com';

insert into public.accounts (user_id, name, account_type, opening_balance)
select id, 'Cash', 'cash', 45.00 from seed_users where email = 'ben@gmail.com';
insert into public.accounts (user_id, name, account_type, opening_balance)
select id, 'Maybank', 'bank', 680.00 from seed_users where email = 'ben@gmail.com';

insert into public.accounts (user_id, name, account_type, opening_balance)
select id, 'TNG eWallet', 'ewallet', 63.20 from seed_users where email = 'cika@gmail.com';
insert into public.accounts (user_id, name, account_type, opening_balance)
select id, 'Shopee Pay', 'ewallet', 210.75 from seed_users where email = 'cika@gmail.com';

-- ---------- helper temp tables ----------
create temp table seed_accts as
select a.id, a.user_id, a.account_type, a.name, u.email
from public.accounts a join seed_users u on u.id = a.user_id;

create temp table seed_cats as
select id, name from public.categories where user_id is null;

-- ---------- AMY expenses (richest dataset for analytics) ----------
-- Row shape: (amount, category, title, merchant, occurred_at, account type).
-- `description` is left null — it's the optional user comment.
insert into public.transactions
  (user_id, transaction_type, amount, category_id, account_id, title, merchant, transaction_date)
select u.id, 'expense', v.amount, c.id, ac.id, v.title, v.merchant, v.occurred_at
from seed_users u cross join
(values
  (8.50,  'Food & Drinks', 'Nasi lemak + teh tarik',    'Cafeteria Kolej', now() - interval '54 days', 'cash'),
  (15.00, 'Transport',     'Grab to campus',            'Grab',            now() - interval '53 days', 'cash'),
  (24.90, 'Food & Drinks', 'McDonald''s dinner',        'McDonald''s',     now() - interval '51 days', 'cash'),
  (6.00,  'Transport',     'LRT touch and go',          'LRT Station',     now() - interval '50 days', 'cash'),
  (45.00, 'Shopping',      'Uniqlo t-shirt',            'Sunway Pyramid',  now() - interval '48 days', 'bank'),
  (12.50, 'Food & Drinks', 'Mamak supper with friends', 'Mamak Baiduri',   now() - interval '46 days', 'cash'),
  (300.00,'Bills',         'Hostel monthly bill',       'Kolej',           now() - interval '44 days', 'bank'),
  (9.90,  'Entertainment', 'Netflix share',             'Online',          now() - interval '42 days', 'cash'),
  (18.00, 'Food & Drinks', 'Chicken rice set',          'Cafeteria Kolej', now() - interval '40 days', 'cash'),
  (5.50,  'Food & Drinks', 'Toast + kopi',              'OldTown',         now() - interval '38 days', 'cash'),
  (27.40, 'Shopping',      'Guardian toiletries',       'Guardian',        now() - interval '36 days', 'bank'),
  (7.80,  'Transport',     'Bus fare card top-up',      'Rapid KL',        now() - interval '34 days', 'cash'),
  (35.00, 'Entertainment', 'Cinema with classmates',    'TGV',             now() - interval '32 days', 'cash'),
  (11.20, 'Food & Drinks', 'Mixed rice lunch',          'Cafeteria Kolej', now() - interval '30 days', 'cash'),
  (89.00, 'Education',     'Reference book',            'MPH',             now() - interval '28 days', 'bank'),
  (6.30,  'Food & Drinks', 'Roti canai breakfast',      'Mamak Baiduri',   now() - interval '26 days', 'cash'),
  (150.00,'Bills',         'Phone plan + wifi share',   'Online',          now() - interval '24 days', 'bank'),
  (14.00, 'Food & Drinks', 'Sushi set lunch',           'Sushi King',      now() - interval '22 days', 'cash'),
  (4.50,  'Transport',     'Motorbike parking',         'Campus',          now() - interval '20 days', 'cash'),
  (22.80, 'Food & Drinks', 'Steamboat dinner',          'Xiabu Xiabu',     now() - interval '18 days', 'cash'),
  (9.00,  'Health',        'Pharmacy vitamins',         'Watsons',         now() - interval '16 days', 'cash'),
  (13.50, 'Food & Drinks', 'Korean fried chicken',      'NeNe Chicken',    now() - interval '14 days', 'cash'),
  (8.20,  'Food & Drinks', 'Bubble tea',                'Chatime',         now() - interval '12 days', 'cash'),
  (26.00, 'Shopping',      'Notebooks + stationery',    'Popular',         now() - interval '10 days', 'bank'),
  (7.00,  'Food & Drinks', 'Economy rice dinner',       'Cafeteria Kolej', now() - interval '8 days',  'cash'),
  (16.90, 'Entertainment', 'Steam game sale',           'Online',          now() - interval '6 days',  'cash'),
  (10.40, 'Food & Drinks', 'Tealive + pastry',          'Tealive',         now() - interval '4 days',  'cash'),
  (23.50, 'Food & Drinks', 'Weekend brunch',            'Kafe Kahve',      now() - interval '2 days',  'cash'),
  (12.00, 'Transport',     'Grab back to campus',       'Grab',            now() - interval '1 days',  'cash')
) as v(amount, cat, title, merchant, occurred_at, acct)
join seed_cats c on c.name = v.cat
join seed_accts ac on ac.user_id = u.id and ac.account_type = v.acct
where u.email = 'amy@gmail.com';

-- ---------- BEN expenses ----------
insert into public.transactions
  (user_id, transaction_type, amount, category_id, account_id, title, merchant, transaction_date)
select u.id, 'expense', v.amount, c.id, ac.id, v.title, v.merchant, v.occurred_at
from seed_users u cross join
(values
  (6.00,  'Food & Drinks', 'Roti canai',               'Mamak Baiduri',  now() - interval '40 days', 'cash'),
  (55.00, 'Shopping',      'Running shoes',            'Sunway Pyramid', now() - interval '35 days', 'bank'),
  (18.50, 'Food & Drinks', 'Pizza Hut delivery',       'Online',         now() - interval '28 days', 'cash'),
  (120.00,'Bills',         'Hostel bill',              'Kolej',          now() - interval '21 days', 'bank'),
  (9.90,  'Food & Drinks', 'Nando''s quarter chicken', 'Nando''s',       now() - interval '15 days', 'cash'),
  (5.00,  'Transport',     'MRT fare',                 'MRT Station',    now() - interval '10 days', 'cash'),
  (14.20, 'Food & Drinks', 'Thai dinner',              'Thaiyai',        now() - interval '5 days',  'cash'),
  (7.50,  'Food & Drinks', 'Ais kacang',               'Cafeteria Kolej',now() - interval '2 days',  'cash')
) as v(amount, cat, title, merchant, occurred_at, acct)
join seed_cats c on c.name = v.cat
join seed_accts ac on ac.user_id = u.id and ac.account_type = v.acct
where u.email = 'ben@gmail.com';

-- ---------- CIKA expenses (ewallet-heavy) ----------
-- Cika has TWO ewallet accounts (TNG eWallet + Shopee Pay), so the
-- join must be scoped to a single account or every expense row would
-- be inserted once per matching account.
insert into public.transactions
  (user_id, transaction_type, amount, category_id, account_id, title, merchant, transaction_date)
select u.id, 'expense', v.amount, c.id, ac.id, v.title, v.merchant, v.occurred_at
from seed_users u cross join
(values
  (4.50,  'Food & Drinks', 'Kampung nasi lemak',    'Cafeteria Kolej', now() - interval '38 days'),
  (25.00, 'Entertainment', 'Karaoke with friends',  'RedBox',          now() - interval '30 days'),
  (12.30, 'Shopping',      'Shopee phone case',     'Shopee',          now() - interval '22 days'),
  (8.80,  'Food & Drinks', 'Boba + toast',          'Chi Cha San Chen',now() - interval '16 days'),
  (3.20,  'Transport',     'TNG bus fare',          'Rapid KL',        now() - interval '11 days'),
  (19.90, 'Food & Drinks', 'Pad thai lunch',        'Village Park',    now() - interval '7 days'),
  (6.70,  'Food & Drinks', 'Milo ais + roti bakar', 'Mamak Baiduri',   now() - interval '3 days')
) as v(amount, cat, title, merchant, occurred_at)
join seed_cats c on c.name = v.cat
join seed_accts ac on ac.user_id = u.id and ac.name = 'TNG eWallet'
where u.email = 'cika@gmail.com';

-- ---------- income: Amy (bank account) ----------
insert into public.transactions
  (user_id, transaction_type, amount, category_id, account_id, title, merchant, transaction_date)
select u.id, 'income', v.amount, c.id, ac.id, v.title, 'Online', v.occurred_at
from seed_users u cross join
(values
  (800.00, 'Allowance',   'Monthly allowance from parents', now() - interval '45 days'),
  (350.00, 'Side Income', 'Tuition class pay',              now() - interval '20 days'),
  (800.00, 'Allowance',   'Monthly allowance from parents', now() - interval '15 days')
) as v(amount, cat, title, occurred_at)
join seed_cats c on c.name = v.cat
join seed_accts ac on ac.user_id = u.id and ac.account_type = 'bank'
where u.email = 'amy@gmail.com';

-- ---------- income: Ben (bank account) ----------
insert into public.transactions
  (user_id, transaction_type, amount, category_id, account_id, title, merchant, transaction_date)
select u.id, 'income', v.amount, c.id, ac.id, v.title, 'Online', v.occurred_at
from seed_users u cross join
(values
  (600.00, 'Allowance',   'Monthly allowance', now() - interval '40 days'),
  (150.00, 'Side Income', 'Sold old textbook', now() - interval '18 days')
) as v(amount, cat, title, occurred_at)
join seed_cats c on c.name = v.cat
join seed_accts ac on ac.user_id = u.id and ac.account_type = 'bank'
where u.email = 'ben@gmail.com';

-- ---------- transfer: Amy moved cash into her bank ----------
insert into public.transactions
  (user_id, transaction_type, amount, category_id, account_id, to_account_id, title, transaction_date)
select u.id, 'transfer', 100.00, null, ac.id, toac.id, 'Top up bank account', now() - interval '12 days'
from seed_users u
join seed_accts ac on ac.user_id = u.id and ac.account_type = 'cash'
join seed_accts toac on toac.user_id = u.id and toac.account_type = 'bank'
where u.email = 'amy@gmail.com';

-- ---------- posts (some with shared transactions) ----------
-- The feed reads the transaction snapshot columns (transaction_title,
-- transaction_category, transaction_merchant, transaction_amount)
-- instead of joining transactions (which RLS hides from friends), so
-- shared-transaction posts must populate them here.
insert into public.posts (
  author_id, content, transaction_id, hide_amount,
  transaction_title, transaction_category, transaction_merchant, transaction_amount
)
select u.id,
  'Makan nasi lemak lagi sekali... duit mana hilang ni? 😅',
  t.id, false,
  t.title, c.name, t.merchant, t.amount
from seed_users u
join public.transactions t on t.user_id = u.id and t.title like 'Nasi lemak%'
left join public.categories c on c.id = t.category_id
where u.email = 'amy@gmail.com'
limit 1;

insert into public.posts (
  author_id, content, transaction_id, hide_amount,
  transaction_title, transaction_category, transaction_merchant, transaction_amount
)
select u.id,
  'Bought new running shoes! Cantik sangat 💪 (amount hidden 🙈)',
  t.id, true,
  t.title, c.name, t.merchant, t.amount
from seed_users u
join public.transactions t on t.user_id = u.id and t.title like 'Running shoes%'
left join public.categories c on c.id = t.category_id
where u.email = 'ben@gmail.com'
limit 1;

insert into public.posts (author_id, content, transaction_id, hide_amount)
select u.id, 'Study group at the cafeteria tomorrow, jom sapa saya!', null, false
from seed_users u where u.email = 'cika@gmail.com';

-- ---------- likes & comments ----------
insert into public.post_likes (post_id, user_id)
select p.id, u.id
from public.posts p, seed_users u
where p.author_id <> u.id
  and p.author_id in (select id from seed_users);

insert into public.post_comments (post_id, user_id, content)
select p.id, u.id, 'Rela bro, saya pun selalu makan situ!'
from public.posts p, seed_users u
where p.author_id = (select id from seed_users where email = 'amy@gmail.com')
  and u.email = 'ben@gmail.com';

insert into public.post_comments (post_id, user_id, content)
select p.id, u.id, 'Nasi lemak 8.50 mahal sikit haha'
from public.posts p, seed_users u
where p.author_id = (select id from seed_users where email = 'amy@gmail.com')
  and u.email = 'cika@gmail.com';

insert into public.post_comments (post_id, user_id, content)
select p.id, u.id, 'Bila nak kupas? Jom lari samey'
from public.posts p, seed_users u
where p.author_id = (select id from seed_users where email = 'ben@gmail.com')
  and u.email = 'cika@gmail.com';

-- sync the denormalized counters with reality
update public.posts p set
  like_count = (select count(*) from public.post_likes l where l.post_id = p.id),
  comment_count = (select count(*) from public.post_comments c where c.post_id = p.id);

-- ---------- done ----------
drop table seed_accts;
drop table seed_cats;
drop table seed_users;
