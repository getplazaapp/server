<script>
	import InfoPage from '$lib/InfoPage.svelte';

	let { form } = $props();

	const errors = {
		empty: 'Write a message first.',
		long: 'That is too long. Keep the message under 2,000 characters.',
		busy: 'Too many messages came in this hour. Try again later.',
		down: 'The message could not be sent. Try again later.'
	};
</script>

<InfoPage title="Support">
	<p>
		Plaza shows what your family can spend, and what it is saving for, from your own Plaza server
		and YNAB budget. It only reads: it moves no money.
	</p>

	<h2>Send a message</h2>
	{#if form?.sent}
		<p class="ok" role="status">Thanks. Your message was sent.</p>
	{:else}
		<form method="POST">
			<label>
				Name <span class="hint">(optional)</span>
				<input name="name" maxlength="100" autocomplete="name" value={form?.values?.name ?? ''} />
			</label>
			<label>
				How to reply <span class="hint">(optional: an email address, if you want an answer)</span>
				<input name="reply" maxlength="200" autocomplete="email" value={form?.values?.reply ?? ''} />
			</label>
			<label>
				Message
				<textarea name="message" required maxlength="2000" rows="6">{form?.values?.message ?? ''}</textarea>
			</label>
			<!-- Hidden from people; bots fill it in. -->
			<label class="trap" aria-hidden="true">
				Website <input name="website" tabindex="-1" autocomplete="off" />
			</label>
			{#if form?.error}<p class="error" role="alert">{errors[form.error]}</p>{/if}
			<button type="submit">Send</button>
		</form>
	{/if}

	<h2>Common questions</h2>
	<h3>What do I type as the server address?</h3>
	<p>The web address of your family's Plaza server, the same one the kitchen board uses.</p>
	<h3>The app asks for a PIN. Which one?</h3>
	<p>
		Your family's 4-digit Plaza PIN. After 10 wrong guesses in an hour, sign-in waits until the
		hour is up.
	</p>
	<h3>I was signed out.</h3>
	<p>
		This happens when someone changes the family PIN or the YNAB token on the server, or removes
		the phone. Sign in again with the current PIN.
	</p>
	<h3>The widget looks old.</h3>
	<p>Open the app once. The widget shows the time of its data along its bottom edge.</p>

	<p><a href="/privacy">Privacy policy</a></p>
</InfoPage>

<style>
	form {
		display: grid;
		gap: 1rem;
	}
	label {
		display: grid;
		gap: 0.35rem;
		font-weight: 600;
	}
	.hint {
		font-weight: 400;
		color: #8d82b8;
		font-size: 0.9em;
	}
	input,
	textarea {
		font: inherit;
		color: #f4ecff;
		background: #1f1745;
		border: 1px solid #3a2f6e;
		border-radius: 10px;
		padding: 0.65rem 0.75rem;
	}
	input:focus,
	textarea:focus {
		outline: 2px solid #35e6e0;
		outline-offset: 1px;
	}
	button {
		justify-self: start;
		font: inherit;
		font-weight: 700;
		color: #150f2e;
		background: #35e6e0;
		border: 0;
		border-radius: 999px;
		padding: 0.6rem 1.6rem;
		cursor: pointer;
	}
	.trap {
		position: absolute;
		left: -10000px;
		width: 1px;
		height: 1px;
		overflow: hidden;
	}
	.ok {
		color: #35e6e0;
	}
	.error {
		color: #ff5ec4;
		margin: 0;
	}
</style>
