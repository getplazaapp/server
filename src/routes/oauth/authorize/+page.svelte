<script>
	let { data, form } = $props();
</script>

<svelte:head><title>Sign in to Plaza</title></svelte:head>

<main>
	<h1>Plaza</h1>
	{#if data.error}
		<p class="msg">{data.error}</p>
	{:else}
		<form method="POST">
			<p class="who" data-testid="destination">
				Signing in <strong>{data.client}</strong>. Plaza sends the sign-in to
				<strong>{data.destination.label}</strong>.
			</p>
			{#if data.destination.kind === 'web'}
				<p class="msg">Only go on if you started this sign-in on {data.destination.label} yourself.</p>
			{/if}
			{#if data.scope === 'board'}
				<label>
					Who is this phone for?
					<input name="name" autocomplete="off" required maxlength="60" value={form?.name ?? ''} />
				</label>
				<label>
					Family PIN
					<input name="secret" type="password" inputmode="numeric" pattern={"[0-9]{4}"} maxlength="4" required autocomplete="off" />
				</label>
			{:else}
				<p class="who">This client wants admin access.</p>
				<label>
					Admin passphrase
					<input name="secret" type="password" required autocomplete="off" />
				</label>
			{/if}
			{#if form?.message || form?.error}<p class="msg" role="alert">{form.message ?? form.error}</p>{/if}
			<button>Sign in</button>
		</form>
	{/if}
</main>

<style>
	:global(body) {
		margin: 0;
		background: #1b1530;
		color: #fff7e8;
		font-family: 'Outfit', system-ui, sans-serif;
	}
	main {
		max-width: 22rem;
		margin: 0 auto;
		padding: 3rem 1rem;
	}
	h1 {
		font-family: 'Righteous', system-ui, sans-serif;
		font-weight: 400;
		font-size: 2.4rem;
		margin: 0 0 1.5rem;
	}
	form {
		display: grid;
		gap: 1rem;
	}
	label {
		display: grid;
		gap: 0.4rem;
		font-weight: 600;
	}
	input {
		font: inherit;
		font-size: 1.2rem;
		padding: 0.7rem 0.8rem;
		border-radius: 0.6rem;
		border: 1px solid #ffffff44;
		background: #ffffff12;
		color: inherit;
	}
	button {
		/* iOS shows its form bar (up, down, done) right under the focused
		   field; the gap keeps "Sign in" clear of it */
		margin-top: 3.75rem;
		font: inherit;
		font-weight: 700;
		font-size: 1.1rem;
		padding: 0.8rem;
		border: 0;
		border-radius: 0.6rem;
		background: #ffb347;
		color: #1b1530;
	}
	.msg {
		color: #ffd2a8;
		margin: 0;
	}
	.who {
		margin: 0;
	}
</style>
