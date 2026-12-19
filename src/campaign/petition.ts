const step = (n: number, title: string, summary: string, body: string) => `
<section data-step="${n}" aria-labelledby="step-${n}">
  <h2 id="step-${n}" tabindex="-1">${n} · ${title}<span></span></h2>
  <div class="sheet"><p class="summary">${summary}</p><div class="details" hidden>${body}</div></div>
</section>`;

const form = `<form method="post" novalidate>
<div class="names">
<label>First name<input name="firstName" autocomplete="given-name" maxlength="80" required></label>
<label>Last name<input name="lastName" autocomplete="family-name" maxlength="80" required></label>
</div>
<label>Email address<input name="email" type="email" autocomplete="email" maxlength="254" required>
<small>We’ll send a confirmation link to this address.</small></label>
<label class="zip">ZIP code<input name="zip" inputmode="numeric" autocomplete="postal-code" pattern="[0-9]{5}" maxlength="5" required></label>
<label>Your experience here <small>Optional · up to 500 characters</small><textarea name="note" rows="3" maxlength="500"></textarea></label>
<label hidden>Leave this blank<input tabindex="-1" autocomplete="off" name="website"></label>
<label class="check"><input type="checkbox" name="consent" required><span>I am signing this petition. My name and ZIP code will go to the agencies named above. <small>Required.</small></span></label>
<label class="check"><input type="checkbox" name="updates"><span>Email me occasional updates about this project. <small>Optional.</small></span></label>
<button class="action" type="submit">Sign the petition</button>
<small><b>Privacy.</b> Only the count appears publicly. Your note stays with the organizers. We keep your email address only if you request updates. We store a private code to prevent repeat signatures. We delete expired requests daily and verified records after one year. Petition records stay separate from the study.</small>
</form>`;

const verify = `<strong class="warning">Not counted yet</strong>
<div id="inbox" hidden>
<h3>Check your email.</h3>
<p>Look for a link at <b id="address"></b>. Open it within 48 hours and confirm your signature.</p>
<button id="again">Send it again</button><button id="edit">Fix my address</button>
<small>Check your spam folder. If you already confirmed, your signature counts once and we won’t send another email.</small>
</div>
<div id="verify" hidden>
<h3>One last step.</h3>
<p>Confirm only if you signed this petition. Your name and ZIP code will go to GDOT, Douglas County and Norfolk Southern.</p>
<button class="action" id="confirm">Confirm my signature</button>
<a href="/petition">Start over</a>
</div>`;

const counted = `<div class="k">Verified · signature <span id="number"></span></div>
<h3>You’re counted. Thank you.</h3>
<p>Send this to one neighbor who drives through here.</p>
<div class="sharing"><button id="copy">Copy link</button><a id="sms">Send a text</a>
<a id="email">Email a neighbor</a><button id="share">Share</button></div>
<div class="more"><a href="/demo">Watch both layouts run</a><a href="/study">Check our work</a></div>`;

export const petition = `<main class="signing inner">
<div class="letter">
<div><div class="k">The petition</div><h1>Let’s fix Sweetwater.</h1></div>
<div class="request">
<p class="k">To the Georgia Department of Transportation, Douglas County and Norfolk Southern</p>
<p>We live, work and drive in Lithia Springs. We ask you to carry out a comprehensive engineering evaluation of Temple Street, Sweetwater Road, US 78 and the railroad crossing between them, and to develop one coordinated plan for all of it.</p>
<p>We ask that you study and design both intersections and the crossing together and make the results public. The resident proposal illustrates one possibility. The evaluation should consider alternatives.</p>
<p data-count role="status">Only signatures confirmed by email count.</p>
</div></div>
<noscript>Please enable JavaScript to check whether signing is open.</noscript>
<div class="sign-steps" id="signing">
${step(1, 'Sign', 'Enter your name, email and ZIP code. Only your name and ZIP code go to the agencies.', form)}
${step(2, 'Confirm your email', 'Open the link we email you and confirm within 48 hours. Your signature stays pending until you confirm.', verify)}
${step(3, 'Counted', 'Your signature joins the verified total. You can then share the petition with a neighbor.', counted)}
</div></main>`;
