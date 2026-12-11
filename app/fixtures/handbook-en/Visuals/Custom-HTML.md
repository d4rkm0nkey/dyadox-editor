# Custom HTML

Dyadox is open at the top: where the built-in types are not enough, you write HTML, CSS and JavaScript. Ideally with the theme variables (`var(--doc-…)`), so it matches the rest of the docs.

## Directly in the page

<div style="padding: 16px; border-radius: var(--doc-radius); color: var(--doc-primary-ink); background: linear-gradient(120deg, var(--doc-primary-fill), var(--doc-system-fill));">
  <strong>Free HTML</strong> works everywhere, even directly in a page.
</div>

Hover over it and click **✎ Edit**: the HTML editor opens with the preview on top and HTML, CSS and JavaScript below, similar to CodePen.

## With CSS and JavaScript

For more than a few lines, use a `.viz` file of its own. In it, HTML, `<style>` and `<script>` may be mixed freely. This one is in `Visuals/Custom-HTML/counter.viz`:

![Counter](Custom-HTML/counter.viz)

Every visual runs on its own: its CSS does not affect the rest of the page, and `document` in the script means only the visual itself.

Scripts only run once you allow them for the folder. Until then, a notice is shown above the visual and the button does not react. Click **Allow scripts in this folder** there or choose **Trust this folder (run scripts)** in the command palette. The reason: a script can read and change your files. So only allow it for docs you wrote yourself or got from a trusted source. Dyadox remembers the permission in your own settings, not in the docs.

## An example from practice: retry calculator

Custom HTML pays off above all where the reader should try something out. A typical case is operations docs that explain configuration values. Here the order service calls the payment provider and retries failed calls with a growing pause. Which values fit together is hard to see in a table. In the calculator you set the values from the configuration and see right away whether all attempts fit into the time after which the gateway gives up:

![Retry calculator](Custom-HTML/repetitions.viz)

For example, change the retries from 4 to 3: then everything fits into the 30 seconds. The file `repetitions.viz` consists of input fields, some CSS with the theme variables and a short script that calculates and draws the timeline. No scripts run in the built site (`dyadox build`). That is why the sentence for the default case is already written into the HTML.

## Clickable mockup in full screen

Before a page gets built, a mockup helps that everyone can talk about: product, development and support. Here it is the checkout of the shop. At the top of the mockup you set what the payment provider answers and see which message the customer then gets. Support then knows what a customer means when they call, and development knows which text to build in:

![Checkout as a mockup](Custom-HTML/checkout.viz)

The **Try me** button brings the mockup into full screen mode with `requestFullscreen()`. **Esc** or **✕ Close** bring you back. If the browser does not allow full screen, the mockup lies as a layer over the whole page.

## Custom HTML in a diagram element: `<part>`

With `<part for="Name">` you replace the content of a single box with your own HTML, here a logo and two lines of text for the payment provider:

![System context with logo](Custom-HTML/context.viz)

The file `context.viz` contains:

```html
<part for="Payment provider">
  <img src="context/payment.svg" alt="" style="height:22px">
  <div style="font-size:12px">PayFlux<br>Card, PayPal, invoice</div>
</part>
```

This works with the mouse as well: select an element in the diagram editor, then **＋ HTML content**.
