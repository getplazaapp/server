<script>
	import InfoPage from '$lib/InfoPage.svelte';
</script>

<InfoPage title="Privacy policy">
	<p>Last updated: November 28, 2026.</p>

	<h2>The short version</h2>
	<p>
		The Plaza iPhone app collects no data for its developer. It talks only to the Plaza server
		that you type in, which your family runs. There are no ads, no analytics and no tracking.
	</p>

	<h2>What the app sends, and to whom</h2>
	<ul>
		<li>
			<strong>Your Plaza server.</strong> When you sign in, the app sends the name you give the
			phone and your family PIN to the server you entered. After that it reads the board with a
			sign-in token, and saves your notification choices and the phone's push tokens there.
		</li>
		<li>
			<strong>Apple.</strong> If you allow notifications, Apple's push service delivers them, as
			for any iPhone app.
		</li>
	</ul>
	<p>The developer of Plaza does not run your server and receives none of this data.</p>

	<h2>What the server keeps</h2>
	<p>
		A Plaza server keeps one small database: each signed-in phone's name, hashes of its sign-in
		tokens, its push tokens, its notification choices, and which notifications went out. It
		reads your budget from YNAB with the family's own YNAB token, and it sends the app only
		category names, amounts left (never below $0), spending this month, and savings goal
		progress. It never sends account balances, income, debt or transactions.
	</p>

	<h2>Removing your data</h2>
	<p>
		Sign out in the app's Settings, or delete the app: the phone's tokens stop working. The
		person who runs your Plaza server can also remove a phone at any time.
	</p>

	<h2>Children</h2>
	<p>Plaza is a tool for a family's own budget. It is not directed at children.</p>

	<h2>Contact</h2>
	<p>Questions: use the form on the <a href="/support">support page</a>.</p>
</InfoPage>
