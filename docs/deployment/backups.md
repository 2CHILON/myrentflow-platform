# Backups

The free MongoDB Atlas database has no backups, so MyRentFlow makes its own.

- **When:** every night at 2:00, Nairobi time, by the job `backup`.
- **What:** the whole database as it was at one moment, in one compressed file.
- **Where:** a private S3 bucket in Ireland ([`infra/backups.tf`](../../infra/backups.tf)), encrypted by Amazon. The app can add a copy, but not read, replace or delete one.
- **How long:** 30 days.

If a copy fails, an [alarm](alarms.md) sends an email. What was written after the last copy is not in it, so at worst one day is lost.

The copies contain everyone's data. Landlords' M-Pesa keys are in them only in encrypted form: without `PAYMENT_KEYS_SECRET`, which is [kept elsewhere](lambda.md#settings), nobody can read them.

## Make a copy now

For example before a risky change. From `infra/`:

```bash
aws lambda invoke --profile myrentflow --function-name myrentflow-jobs --cli-binary-format raw-in-base64-out --payload file://make-backup.json answer.json
```

## Practise

A backup that nobody has restored is only a hope. Do this once a month, from the repository root:

```bash
npm run backup:restore
```

It puts the newest copy into a throw-away database on this computer, counts what came back, and deletes it again. The real database is not touched.

## Restore after an accident

A copy is never written over existing data. It goes into a new, empty database, and then the app is pointed at that one.

1. **See which copies exist**, and choose the last one before the accident. The names are in UTC, 3 hours behind Nairobi.

   ```bash
   aws s3 ls --profile myrentflow s3://$(terraform -chdir=infra output -raw backup_bucket)
   ```

2. **Allow the new name.** In Atlas, under **Database Access**, give the production user `readWrite` on a new database, such as `myrentflow-production-2`.
3. **Restore.** In `apps/api/.env`, set `RESTORE_URI` to the production connection string with the new database name, then:

   ```bash
   npm run backup:restore -- 2026-12-20T23-00Z.jsonl.gz
   ```

   Remove `RESTORE_URI` afterwards.
4. **Switch the app over.** In Parameter Store, change the database name in `/myrentflow/production/MONGODB_URI`. The functions read it only when they start. To start fresh copies, open both functions in the Lambda console and change something harmless under **Configuration**, such as the description.
5. **Create the indexes** with `prepare-database.json`, as after [every new version](lambda.md#put-a-new-version-online).

Keep the old database until everything has been checked.
