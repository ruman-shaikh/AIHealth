-- Synthetic examples. One unassigned record deliberately tests scope boundaries.
BEGIN;
WITH people AS (
 SELECT n, full_name, CASE WHEN n%2=1 THEN 'Female' ELSE 'Male' END AS sex,
        27 + (n*13)%46 AS age
 FROM unnest(ARRAY['Olivia Bennett','James Carter','Sophia Patel','Ethan Brooks',
 'Maya Torres','Daniel Kim','Amelia Foster','Lucas Rivera','Zoe Mitchell','Noah Adams',
 'Nina Singh','Isaac Johnson','Grace Morgan','Leo Walker','Aisha Ali','Owen Blake',
 'Chloe Reyes','Caleb Wong','Avery Taylor']) WITH ORDINALITY AS names(full_name,n)
)
INSERT INTO patients
SELECT 'AH-'||(1041+n), full_name, current_date - make_interval(years=>age::int),
 sex, '202-555-01'||lpad(n::text,2,'0'), CASE WHEN n=19 THEN 'other' ELSE 'doctor' END,
 CASE WHEN n=5 THEN jsonb_build_object('sex',sex) ELSE
 '{"sg":1.02,"al":0,"su":0,"bu":24,"sod":140,"pot":4.1,"hemo":14,"pcv":44,
 "wc":7200,"rc":5.1,"rbc":"normal","pc":"normal","pcc":"notpresent","ba":"notpresent",
 "htn":"no","dm":"no","cad":"no","appet":"good","pe":"no","ane":"no","chest_pain":2,
 "fasting_sugar_gt_120":0,"resting_ecg":0,"bilirubin_total":0.9,"bilirubin_direct":0.3,
 "alk_phos":180,"alt":24,"ast":25,"protein":7.1,"albumin":4,"ag_ratio":1.3,
 "polyuria":"No","polydipsia":"No","weight_loss":"No","weakness":"Yes","polyphagia":"No",
 "genital_thrush":"No","blurred_vision":"No","itching":"No","irritability":"No",
 "delayed_healing":"No","paresis":"No","stiffness":"No","alopecia":"No","obesity":"No"}'::jsonb
 || jsonb_build_object('sex',sex,'bp',68+n%7*3,'resting_bp',111+n%8*4,
 'cholesterol',160+n*4,'sc',0.75+n%6*0.08,'bgr',90+n%7*5) END
FROM people;

INSERT INTO observations
SELECT id,current_date-i*7,(measurements->>'bgr')::int+((i*17+idnum)%23)-11,
 (measurements->>'resting_bp')::int+((i*11+idnum)%17)-8,
 (measurements->>'sc')::numeric+((i*5+idnum)%9-4)*0.03
FROM (SELECT *,right(id,2)::int AS idnum FROM patients WHERE measurements ? 'sc') p,
generate_series(1,11) i;
INSERT INTO observations
SELECT id,current_date,(measurements->>'bgr')::int,(measurements->>'resting_bp')::int,
 (measurements->>'sc')::numeric FROM patients WHERE measurements ? 'sc';

INSERT INTO visits(patient,scheduled,reason,status)
SELECT 'AH-'||(1041+1+(abs(d)*5+i)%18),
 current_date+d+time '08:30'+interval '30 minutes'*i,
 (ARRAY['Follow-up','Annual exam','Lab review','Consultation','Medication review'])[(i%5)+1],
 CASE WHEN d<0 OR d=0 AND i<2 THEN 'Completed' WHEN d=0 AND i=2 THEN 'Checked in'
 ELSE 'Scheduled' END
FROM generate_series(-29,6) d, generate_series(0,13) i
WHERE i < (CASE WHEN d=0 THEN 10 WHEN d>0 THEN 5+abs(d)%4 ELSE
 (ARRAY[7,10,8,12,9,6,4,8,11,9,13,11,7,5])[1+(d+42)%14] END);

INSERT INTO tasks(patient,title,due,priority) VALUES
('AH-1044','Review metabolic panel',current_date-1,'High'),
('AH-1043','Confirm cardiology referral',current_date,'High'),
('AH-1042','Send visit summary',current_date,'Normal'),
('AH-1046','Request missing lab results',current_date,'Normal'),
('AH-1045','Schedule follow-up call',current_date+1,'Low'),
('AH-1047','Reconcile medication list',current_date+2,'Normal');
INSERT INTO events(patient,actor,summary,recorded)
SELECT id,'system','Patient enrolled at Northside Clinic',now()-interval '4 months' FROM patients;
COMMIT;
