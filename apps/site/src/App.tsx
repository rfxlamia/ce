import { ConfigModal } from './components/ConfigModal';
import { ContactSheet } from './components/ContactSheet';
import { DitherType } from './components/DitherType';
import { Grain } from './components/Grain';
import { OutcomeTabs } from './components/OutcomeTabs';
import { OutcomeTiles } from './components/OutcomeTiles';
import { SampleReport } from './components/SampleReport';
import { SnippetBlock } from './components/SnippetBlock';
import { ThemeToggle } from './components/ThemeToggle';
import { REPOSITORY_URL } from './content/links';
import { SECTIONS } from './content/sections';
import { ACTION_SNIPPET, CONFIG_SNIPPET, INSTALL_SNIPPET } from './content/snippets';

export function App() {
  return (
    <>
      <a className="skip" href="#top">
        Skip to content
      </a>
      <header className="bar">
        <div className="bar-inner">
          <a className="mark" href="#top">
            Continuous Evidence
          </a>
          <nav aria-label="Sections">
            <ul>
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`}>{s.title}</a>
                </li>
              ))}
            </ul>
          </nav>
          <div className="bar-tools">
            <a className="bar-button" href={REPOSITORY_URL}>
              GitHub
            </a>
            <ThemeToggle />
          </div>
        </div>
      </header>
      <main id="top" tabIndex={-1}>
        <div className="hero">
          <div className="frame hero-grid">
            <div className="hero-copy">
              <h1>
                <span className="accent">Runtime Evidence</span> for the Changes your Checks leave unproven.</h1>
              <p className="lede">
                Continuous Evidence (CE) runs a Change in a real browser and hands you Evidence you can
                inspect: the actions taken, the observations, the screenshots. When your existing Checks
                already cover the Change, CE steps aside and says so.
              </p>
              <SnippetBlock text={INSTALL_SNIPPET} label="Copy install" />
              <p className="hero-links">
                <a className="button" href="#quick-start">
                  Quick start
                </a>
                <a className="button" href={REPOSITORY_URL}>
                  View on GitHub
                </a>
              </p>
            </div>
            <OutcomeTiles />
          </div>
        </div>
        <section id="problem" aria-labelledby="problem-title">
          <div className="frame split">
            <h2 id="problem-title">Problem</h2>
            <div className="prose">
              <p className="statement">
                A Change can pass builds, tests and other Checks while its behavior when executed stays
                unproven. CE produces Evidence from runtime observation, and a reader can inspect that
                Evidence.
              </p>
              <p>
                CE does not repeat verification that existing Checks already provide adequately. CE does
                not promise that every Change is correct.
              </p>
            </div>
          </div>
        </section>
        <section id="how-ce-decides" aria-labelledby="how-ce-decides-title">
          <div className="frame split">
            <h2 id="how-ce-decides-title">How CE decides</h2>
            <div className="prose">
              <p>
                Deterministic code decides the Outcome of a run. A model answer does not decide it
                directly.
              </p>
              <OutcomeTabs />
              <p>ERROR means the CE process failed to complete.</p>
            </div>
          </div>
        </section>
        <section id="sample-report" aria-labelledby="sample-report-title">
          <div className="frame split split-stack">
            <h2 id="sample-report-title">Sample report</h2>
            <div className="prose">
              <ContactSheet />
              <SampleReport />
            </div>
          </div>
        </section>
        <section id="quick-start" aria-labelledby="quick-start-title">
          <div className="frame split split-flip">
            <h2 id="quick-start-title">Quick start</h2>
            <div className="prose">
              <p>
                Install CE with the command at the top of this page, then add a ce.yml file to the root
                of your repository:
              </p>
              <SnippetBlock text={CONFIG_SNIPPET} label="Copy ce.yml" />
              <ConfigModal />
              <p>Then add a workflow that runs the CE Action:</p>
              <SnippetBlock text={ACTION_SNIPPET} label="Copy workflow" />
              <p>
                An OpenRouter API key is required in v0. Jev, CE&apos;s classifier, uses it. Store the
                key as the repository secret OPENROUTER_API_KEY.
              </p>
              <p>
                The Action posts an evidence comment on the pull request and uploads the Evidence as a
                workflow artifact.
              </p>
            </div>
          </div>
        </section>
      </main>
      <footer>
        <div className="frame footer-grid">
          <ul className="footer-links">
            <li>
              <a href="./evidence/latest/">Latest CE report</a>
            </li>
            <li>
              <a href="./sample-report/">Sample report (EVIDENCED)</a>
            </li>
            <li>
              <a href="./demo/">Demo app</a>
            </li>
            <li>
              <a href={REPOSITORY_URL}>Source on GitHub</a>
            </li>
          </ul>
          <div className="wordmark">
            <span className="sr-only">Continuous Evidence</span>
            <DitherType text="Continuous Evidence" />
          </div>
        </div>
      </footer>
      <Grain />
    </>
  );
}
