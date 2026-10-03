import { motion } from "framer-motion";
import { Phone, ArrowRight } from "lucide-react";

function ConciergeMascot() {
  return (
    <motion.div
      className="mascot-wrap"
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.8, delay: 0.25 }}
      aria-label="A hotel concierge mascot bowing politely"
    >
      <motion.svg
        className="mascot"
        viewBox="0 0 280 280"
        role="img"
        aria-hidden="true"
        animate={{ rotate: [0, -7, 0] }}
        transition={{
          duration: 3.8,
          repeat: Infinity,
          repeatType: "mirror",
          ease: "easeInOut",
        }}
      >
        <ellipse className="mascot-shadow" cx="140" cy="250" rx="70" ry="10" />

        <g className="mascot-body">
          <path className="mascot-suit" d="M96 151 C112 137 168 137 184 151 L198 232 C178 247 102 247 82 232 Z" />
          <path className="mascot-shirt" d="M126 151 L140 178 L154 151 L149 190 L131 190 Z" />
          <path className="mascot-tie" d="M140 168 L148 183 L140 202 L132 183 Z" />

          <path className="mascot-arm mascot-arm-left" d="M101 158 C78 173 68 198 57 214 C53 220 58 227 65 224 C84 216 101 197 112 177" />
          <path className="mascot-arm mascot-arm-right" d="M179 158 C202 173 212 198 223 214 C227 220 222 227 215 224 C196 216 179 197 168 177" />

          <circle className="mascot-hand" cx="61" cy="219" r="8" />
          <circle className="mascot-hand" cx="219" cy="219" r="8" />

          <path className="mascot-neck" d="M128 132 L152 132 L155 154 C148 162 132 162 125 154 Z" />
          <ellipse className="mascot-face" cx="140" cy="103" rx="43" ry="45" />
          <path className="mascot-hair" d="M99 102 C96 67 112 45 140 44 C168 45 184 67 181 102 C169 84 157 76 140 76 C123 76 111 84 99 102 Z" />

          <path className="mascot-ear" d="M101 104 C89 100 88 119 102 122" />
          <path className="mascot-ear" d="M179 104 C191 100 192 119 178 122" />

          <circle className="mascot-eye" cx="124" cy="106" r="3.2" />
          <circle className="mascot-eye" cx="156" cy="106" r="3.2" />
          <path className="mascot-smile" d="M130 124 Q140 130 150 124" />

          <path className="mascot-hat" d="M99 71 Q140 48 181 71 L174 82 Q140 68 106 82 Z" />
          <path className="mascot-hat-band" d="M103 72 Q140 61 177 72 L175 81 Q140 72 105 81 Z" />
          <circle className="mascot-hat-badge" cx="140" cy="69" r="5" />
        </g>
      </motion.svg>
    </motion.div>
  );
}

function App() {
  return (
    <main className="maintenance-page">
      <div className="maintenance-background" aria-hidden="true">
        <img src="/hotel-exterior-1.jpg" alt="" />
        <div className="maintenance-overlay" />
      </div>

      <header className="maintenance-header">
        <a href="/" className="maintenance-brand" aria-label="Guilistan Hotel home">
          <span className="brand-mark">G</span>
          <span>
            <strong>Guilistan</strong>
            <small>Heritage Stay · Srinagar</small>
          </span>
        </a>

        <span className="maintenance-status">
          <i />
          Temporarily unavailable
        </span>
      </header>

      <section className="maintenance-content">
        <div className="maintenance-card">
          <div className="maintenance-copy">
            <div className="ornament" aria-hidden="true">
              <span />
              <b>G</b>
              <span />
            </div>

            <p className="maintenance-eyebrow">A LITTLE PAUSE</p>

            <h1>
              Our website is
              <br />
              <em>under maintenance.</em>
            </h1>

            <p className="maintenance-message">
              We are currently updating our room booking service and preparing
              a better experience for our guests. We sincerely apologize for
              the inconvenience and thank you for your patience.
            </p>

            <div className="contact-panel">
              <div>
                <span className="contact-label">ROOM BOOKINGS &amp; INFORMATION</span>
                <strong>Please contact our reception</strong>
              </div>

              <div className="phone-list">
                <a href="tel:+919149607489">
                  <Phone size={16} />
                  +91 91496 07489
                  <ArrowRight size={14} />
                </a>
                <a href="tel:+919596306053">
                  <Phone size={16} />
                  +91 95963 06053
                  <ArrowRight size={14} />
                </a>
              </div>
            </div>

            <p className="apology">
              We look forward to welcoming you to Guilistan.
            </p>
          </div>

          <div className="maintenance-mascot">
            <div className="mascot-label">With our apologies</div>
            <ConciergeMascot />
            <div className="mascot-caption">
              <strong>Guilistan Concierge</strong>
              <span>Thank you for your understanding</span>
            </div>
          </div>
        </div>
      </section>

      <footer className="maintenance-footer">
        <span>BUCHWARA · DAL GATE · SRINAGAR</span>
        <span>© {new Date().getFullYear()} Guilistan Hotel</span>
      </footer>
    </main>
  );
}

export default App;
