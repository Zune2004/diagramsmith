# Contributing to diagramsmith

Bug reports, fixes and small improvements are welcome. For a larger change, open an issue first, so that nobody builds something that does not fit.

## Set up

You need Node.js 22.13 or newer, and Chrome or Edge.

```bash
git clone https://github.com/Zune2004/diagramsmith.git
cd diagramsmith
npm ci --prefix skills/diagramsmith/tools
node skills/diagramsmith/tools/diagram.mjs doctor
```

`npm ci` downloads a few hundred MB once. npm may warn that Puppeteer's install script was blocked. That is fine: your own browser is used. `doctor` tells you what is missing.

## Run the tests

```bash
npm test
npm run check
```

`npm test` starts a real headless browser and takes a few minutes. To run one file:

```bash
node --test tests/mermaid.test.mjs
```

To see your change in a page, build the demo and open `demo.html`:

```bash
npm run demo
```

## Report a bug

[Open an issue](https://github.com/Zune2004/diagramsmith/issues) with:

- the smallest `.mmd` or `.json` file that shows the problem, with nothing private in it;
- the exact command, what you expected, and what happened (a screenshot helps);
- the output of `doctor`, and your operating system.

## A good pull request

- does one thing, and says why;
- has a test that fails without the change and passes with it;
- passes `npm test` and `npm run check`; the same tests run on Linux and Windows for every pull request;
- adds a line at the top of `CHANGELOG.md` if users will notice the change;
- shows a before and after picture if the drawing changes;
- adds no new dependency without asking first, and nothing that sends data anywhere: diagrams stay on the user's computer.

## Changes made with AI tools

They are welcome under the same rules, plus three:

- you understand the change and can explain it in your own words;
- you ran the tests yourself and looked at the result;
- you say in the pull request that you used an AI tool, and for what.

By contributing you agree that your work is published under the [MIT licence](LICENSE).
