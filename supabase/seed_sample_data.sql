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
delete from public.posts where author_id in (select id from seed_users);
delete from public.friends where user_id in (select id from seed_users);
delete from public.friend_requests where from_user in (select id from seed_users);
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
select id, name from public.categories;

-- ---------- AMY expenses (richest dataset for analytics) ----------
-- Last column picks which account type the expense hits.
insert into public.transactions
  (user_id, transaction_type, amount, category_id, account_id, description, transaction_date, location)
select u.id, 'expense', v.amount, c.id, ac.id, v.description, v.occurred_at, v.location
from seed_users u cross join
(values
  (8.50,  'Food & Drinks', 'Nasi lemak + teh tarik',    now() - interval '54 days', 'Cafeteria Kolej', 'cash'),
  (15.00, 'Transport',     'Grab to campus',            now() - interval '53 days', 'Grab',            'cash'),
  (24.90, 'Food & Drinks', 'McDonald''s dinner',        now() - interval '51 days', 'McDonald''s',     'cash'),
  (6.00,  'Transport',     'LRT touch and go',          now() - interval '50 days', 'LRT Station',     'cash'),
  (45.00, 'Shopping',      'Uniqlo t-shirt',            now() - interval '48 days', 'Sunway Pyramid',  'bank'),
  (12.50, 'Food & Drinks', 'Mamak supper with friends', now() - interval '46 days', 'Mamak Baiduri',   'cash'),
  (300.00,'Bills',         'Hostel monthly bill',       now() - interval '44 days', 'Kolej',           'bank'),
  (9.90,  'Entertainment', 'Netflix share',             now() - interval '42 days', 'Online',          'cash'),
  (18.00, 'Food & Drinks', 'Chicken rice set',          now() - interval '40 days', 'Cafeteria Kolej', 'cash'),
  (5.50,  'Food & Drinks', 'Toast + kopi',              now() - interval '38 days', 'OldTown',         'cash'),
  (27.40, 'Shopping',      'Guardian toiletries',       now() - interval '36 days', 'Guardian',        'bank'),
  (7.80,  'Transport',     'Bus fare card top-up',      now() - interval '34 days', 'Rapid KL',        'cash'),
  (35.00, 'Entertainment', 'Cinema with classmates',    now() - interval '32 days', 'TGV',             'cash'),
  (11.20, 'Food & Drinks', 'Mixed rice lunch',          now() - interval '30 days', 'Cafeteria Kolej', 'cash'),
  (89.00, 'Education',     'Reference book',            now() - interval '28 days', 'MPH',             'bank'),
  (6.30,  'Food & Drinks', 'Roti canai breakfast',      now() - interval '26 days', 'Mamak Baiduri',   'cash'),
  (150.00,'Bills',         'Phone plan + wifi share',   now() - interval '24 days', 'Online',          'bank'),
  (14.00, 'Food & Drinks', 'Sushi set lunch',           now() - interval '22 days', 'Sushi King',      'cash'),
  (4.50,  'Transport',     'Motorbike parking',         now() - interval '20 days', 'Campus',          'cash'),
  (22.80, 'Food & Drinks', 'Steamboat dinner',          now() - interval '18 days', 'Xiabu Xiabu',     'cash'),
  (9.00,  'Health',        'Pharmacy vitamins',         now() - interval '16 days', 'Watsons',         'cash'),
  (13.50, 'Food & Drinks', 'Korean fried chicken',      now() - interval '14 days', 'NeNe Chicken',    'cash'),
  (8.20,  'Food & Drinks', 'Bubble tea',                now() - interval '12 days', 'Chatime',         'cash'),
  (26.00, 'Shopping',      'Notebooks + stationery',    now() - interval '10 days', 'Popular',         'bank'),
  (7.00,  'Food & Drinks', 'Economy rice dinner',       now() - interval '8 days',  'Cafeteria Kolej', 'cash'),
  (16.90, 'Entertainment', 'Steam game sale',           now() - interval '6 days',  'Online',          'cash'),
  (10.40, 'Food & Drinks', 'Tealive + pastry',          now() - interval '4 days',  'Tealive',         'cash'),
  (23.50, 'Food & Drinks', 'Weekend brunch',            now() - interval '2 days',  'Kafe Kahve',      'cash'),
  (12.00, 'Transport',     'Grab back to campus',       now() - interval '1 days',  'Grab',            'cash')
) as v(amount, cat, description, occurred_at, location, acct)
join seed_cats c on c.name = v.cat
join seed_accts ac on ac.user_id = u.id and ac.account_type = v.acct
where u.email = 'amy@gmail.com';

-- ---------- BEN expenses ----------
insert into public.transactions
  (user_id, transaction_type, amount, category_id, account_id, description, transaction_date, location)
select u.id, 'expense', v.amount, c.id, ac.id, v.description, v.occurred_at, v.location
from seed_users u cross join
(values
  (6.00,  'Food & Drinks', 'Roti canai',               now() - interval '40 days', 'Mamak Baiduri',  'cash'),
  (55.00, 'Shopping',      'Running shoes',            now() - interval '35 days', 'Sunway Pyramid', 'bank'),
  (18.50, 'Food & Drinks', 'Pizza Hut delivery',       now() - interval '28 days', 'Online',         'cash'),
  (120.00,'Bills',         'Hostel bill',              now() - interval '21 days', 'Kolej',          'bank'),
  (9.90,  'Food & Drinks', 'Nando''s quarter chicken', now() - interval '15 days', 'Nando''s',       'cash'),
  (5.00,  'Transport',     'MRT fare',                 now() - interval '10 days', 'MRT Station',    'cash'),
  (14.20, 'Food & Drinks', 'Thai dinner',              now() - interval '5 days',  'Thaiyai',        'cash'),
  (7.50,  'Food & Drinks', 'Ais kacang',               now() - interval '2 days',  'Cafeteria Kolej','cash')
) as v(amount, cat, description, occurred_at, location, acct)
join seed_cats c on c.name = v.cat
join seed_accts ac on ac.user_id = u.id and ac.account_type = v.acct
where u.email = 'ben@gmail.com';

-- ---------- CIKA expenses (ewallet-heavy) ----------
insert into public.transactions
  (user_id, transaction_type, amount, category_id, account_id, description, transaction_date, location)
select u.id, 'expense', v.amount, c.id, ac.id, v.description, v.occurred_at, v.location
from seed_users u cross join
(values
  (4.50,  'Food & Drinks', 'Kampung nasi lemak',    now() - interval '38 days', 'Cafeteria Kolej', 'ewallet'),
  (25.00, 'Entertainment', 'Karaoke with friends',  now() - interval '30 days', 'RedBox',          'ewallet'),
  (12.30, 'Shopping',      'Shopee phone case',     now() - interval '22 days', 'Shopee',          'ewallet'),
  (8.80,  'Food & Drinks', 'Boba + toast',          now() - interval '16 days', 'Chi Cha San Chen','ewallet'),
  (3.20,  'Transport',     'TNG bus fare',          now() - interval '11 days', 'Rapid KL',        'ewallet'),
  (19.90, 'Food & Drinks', 'Pad thai lunch',        now() - interval '7 days',  'Village Park',    'ewallet'),
  (6.70,  'Food & Drinks', 'Milo ais + roti bakar', now() - interval '3 days',  'Mamak Baiduri',   'ewallet')
) as v(amount, cat, description, occurred_at, location, acct)
join seed_cats c on c.name = v.cat
join seed_accts ac on ac.user_id = u.id and ac.account_type = v.acct
where u.email = 'cika@gmail.com';

-- ---------- income: Amy (bank account) ----------
insert into public.transactions
  (user_id, transaction_type, amount, category_id, account_id, description, transaction_date, location)
select u.id, 'income', v.amount, c.id, ac.id, v.description, v.occurred_at, 'Online'
from seed_users u cross join
(values
  (800.00, 'Allowance',   'Monthly allowance from parents', now() - interval '45 days'),
  (350.00, 'Side Income', 'Tuition class pay',              now() - interval '20 days'),
  (800.00, 'Allowance',   'Monthly allowance from parents', now() - interval '15 days')
) as v(amount, cat, description, occurred_at)
join seed_cats c on c.name = v.cat
join seed_accts ac on ac.user_id = u.id and ac.account_type = 'bank'
where u.email = 'amy@gmail.com';

-- ---------- income: Ben (bank account) ----------
insert into public.transactions
  (user_id, transaction_type, amount, category_id, account_id, description, transaction_date, location)
select u.id, 'income', v.amount, c.id, ac.id, v.description, v.occurred_at, 'Online'
from seed_users u cross join
(values
  (600.00, 'Allowance',   'Monthly allowance', now() - interval '40 days'),
  (150.00, 'Side Income', 'Sold old textbook', now() - interval '18 days')
) as v(amount, cat, description, occurred_at)
join seed_cats c on c.name = v.cat
join seed_accts ac on ac.user_id = u.id and ac.account_type = 'bank'
where u.email = 'ben@gmail.com';

-- ---------- transfer: Amy moved cash into her bank ----------
insert into public.transactions
  (user_id, transaction_type, amount, category_id, account_id, to_account_id, description, transaction_date)
select u.id, 'transfer', 100.00, null, ac.id, toac.id, 'Top up bank account', now() - interval '12 days'
from seed_users u
join seed_accts ac on ac.user_id = u.id and ac.account_type = 'cash'
join seed_accts toac on toac.user_id = u.id and toac.account_type = 'bank'
where u.email = 'amy@gmail.com';

-- ---------- posts (some with shared transactions) ----------
insert into public.posts (author_id, content, transaction_id, hide_amount)
select u.id,
  'Makan nasi lemak lagi sekali... duit mana hilang ni? 😅',
  (select t.id from public.transactions t
   where t.user_id = u.id and t.description like 'Nasi lemak%' limit 1),
  false
from seed_users u where u.email = 'amy@gmail.com';

insert into public.posts (author_id, content, transaction_id, hide_amount)
select u.id,
  'Bought new running shoes! Cantik sangat 💪 (amount hidden 🙈)',
  (select t.id from public.transactions t
   where t.user_id = u.id and t.description like 'Running shoes%' limit 1),
  true
from seed_users u where u.email = 'ben@gmail.com';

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
