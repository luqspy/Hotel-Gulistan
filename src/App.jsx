import { motion } from "framer-motion";
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  MapPin,
  Menu,
  Phone,
  Sparkles,
  X,
} from "lucide-react";
import { useState } from "react";

function App() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="site">
      {/* NAVIGATION */}
      <header className="navbar">
        <a href="#home" className="logo">
          <span className="logo-mark">G</span>

          <span className="logo-text">
            <strong>Guilistan</strong>
            <small>Heritage Stay · Srinagar</small>
          </span>
        </a>

        <nav className={menuOpen ? "nav-links open" : "nav-links"}>
          <a href="#rooms" onClick={() => setMenuOpen(false)}>
            Rooms
          </a>

          <a href="#experience" onClick={() => setMenuOpen(false)}>
            Experience
          </a>

          <a href="#breakfast" onClick={() => setMenuOpen(false)}>
            Breakfast
          </a>

          <a href="#location" onClick={() => setMenuOpen(false)}>
            Location
          </a>

          <a
            href="#booking"
            className="nav-button"
            onClick={() => setMenuOpen(false)}
          >
            Book your stay <ArrowRight size={15} />
          </a>
        </nav>

        <button
          className="mobile-menu"
          onClick={() => setMenuOpen(!menuOpen)}
          aria-label="Open menu"
        >
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </header>

      {/* HERO */}
      <section className="hero" id="home">
        <div className="hero-image">
          <img
            src="hotel-exterior-1.jpg"
            alt="Guilistan Hotel in Srinagar"
          />

          <div className="hero-overlay" />
        </div>

        <div className="hero-content">
          <motion.div
            className="hero-copy"
            initial={{ opacity: 0, y: 35 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9 }}
          >
            <div className="eyebrow">
              <Sparkles size={14} />
              A quiet corner of Kashmir
            </div>

            <h1>
              Stay where
              <br />
              <em>the valley feels close.</em>
            </h1>

            <p>
              Discover a warm heritage stay in Buchwara, Dal Gate — where
              thoughtful hospitality meets the timeless beauty of Srinagar.
            </p>

            <div className="hero-buttons">
              <a href="#booking" className="button light-button">
                Plan your stay
                <ArrowRight size={16} />
              </a>

              <a href="#experience" className="discover-link">
                Explore Guilistan
                <ChevronDown size={16} />
              </a>
            </div>
          </motion.div>

          <div className="hero-location">
            <span />
            <div>
              BUCHWARA · DAL GATE
              <br />
              SRINAGAR, KASHMIR
            </div>
          </div>
        </div>

        <div className="scroll-down">
          Scroll to discover
          <span />
        </div>
      </section>

      {/* BOOKING BAR */}
      <section className="booking-wrapper" id="booking">
        <div className="booking-card">
          <div className="booking-title">
            <span>PLAN YOUR STAY</span>
            <h2>Find your room</h2>
          </div>

          <div className="booking-fields">
            <label>
              <span>
                <CalendarDays size={15} />
                CHECK-IN
              </span>

              <input type="date" />
            </label>

            <label>
              <span>
                <CalendarDays size={15} />
                CHECK-OUT
              </span>

              <input type="date" />
            </label>

            <label>
              <span>GUESTS</span>

              <select defaultValue="2">
                <option value="1">1 Guest</option>
                <option value="2">2 Guests</option>
                <option value="3">3 Guests</option>
                <option value="4">4 Guests</option>
                <option value="5">5+ Guests</option>
              </select>
            </label>

            <button className="button dark-button">
              Check availability
              <ArrowRight size={16} />
            </button>
          </div>

          <div className="booking-note">
            ✓ Taxes included · Check-in before 11 PM
          </div>
        </div>
      </section>

      {/* INTRO */}
      <section className="intro section" id="experience">
        <div className="section-number">01 / THE GUILISTAN FEELING</div>

        <div className="intro-grid">
          <h2>
            A stay with
            <br />
            <em>a sense of place.</em>
          </h2>

          <div className="intro-text">
            <p className="large-text">
              Guilistan is made for travellers who want more than a room. It
              is a place to slow down, settle in, and experience Srinagar at a
              gentler pace.
            </p>

            <p>
              Located in Buchwara near Dal Gate, our hotel offers a convenient
              base for discovering the lake, gardens, markets, and the
              character of the old city.
            </p>

            <a href="#location" className="dark-link">
              Find us in Srinagar <ArrowRight size={16} />
            </a>
          </div>
        </div>
      </section>

      {/* IMAGE STORY */}
      <section className="image-story section">
        <div className="large-photo">
          <img
            src="hotel-exterior-2.jpg"
            alt="Guilistan Hotel exterior"
          />

          <div className="photo-caption">
            <span>Guilistan Hotel</span>
            <span>Buchwara · Srinagar</span>
          </div>
        </div>

        <div className="story-card">
          <div className="story-symbol">✳</div>

          <p>
            Rooted in Kashmiri warmth, Guilistan brings together calm spaces,
            practical comfort, and personal hospitality.
          </p>

          <div className="story-line" />

          <small>Your base for the valley</small>
        </div>
      </section>

      {/* ROOMS */}
      <section className="rooms section" id="rooms">
        <div className="rooms-heading">
          <div>
            <div className="section-number">02 / ROOMS & STAYS</div>

            <h2>
              Make yourself
              <br />
              <em>at home.</em>
            </h2>
          </div>

          <a href="#booking" className="dark-link">
            View booking options <ArrowRight size={16} />
          </a>
        </div>

        <div className="room-grid">
          <RoomCard
            title="Deluxe Balcony Room"
            price="₹3,000"
            description="A spacious stay with a private balcony, mini kitchen, and breakfast included."
            image="/images/exterior-1.jpeg"
            features={[
              "Private balcony",
              "Mini kitchen",
              "Breakfast included",
            ]}
          />

          <RoomCard
            title="Heritage Comfort Room"
            price="₹2,200"
            description="A comfortable first-floor room designed for peaceful stays in Srinagar."
            image="/images/exterior-2.jpeg"
            features={[
              "First-floor room",
              "Comfortable bedding",
              "Attached bathroom",
            ]}
          />

          <RoomCard
            title="Heritage Standard Room"
            price="From ₹1,800"
            description="A simple, warm, and affordable room for travellers exploring Kashmir."
            image="/images/exterior-1.jpeg"
            features={[
              "Ground-floor options",
              "Essential amenities",
              "Value stay",
            ]}
          />
        </div>
      </section>

      {/* AMENITIES */}
      <section className="amenities">
        <div className="section">
          <div className="section-number light">
            03 / SIMPLE COMFORTS
          </div>

          <h2>
            Everything you need.
            <br />
            <em>Nothing you don't.</em>
          </h2>

          <div className="amenity-grid">
            <Amenity
              icon="✦"
              title="Comfortable rooms"
              text="Restful spaces designed for a peaceful night."
            />

            <Amenity
              icon="☕"
              title="Breakfast"
              text="Start your morning with a nourishing breakfast."
            />

            <Amenity
              icon="⌖"
              title="Central location"
              text="Stay close to Dal Gate and Srinagar's essential sights."
            />

            <Amenity
              icon="✆"
              title="Personal assistance"
              text="Reach reception whenever you need help."
            />
          </div>
        </div>
      </section>

      {/* BREAKFAST */}
      <section className="breakfast section" id="breakfast">
        <div className="breakfast-image">
          <img
            src="/images/exterior-2.jpeg"
            alt="Guilistan Hotel"
          />
        </div>

        <div className="breakfast-content">
          <div className="section-number">04 / START THE DAY</div>

          <h2>
            Mornings made
            <br />
            <em>deliciously easy.</em>
          </h2>

          <p>
            Ease into the day with breakfast at Guilistan. Our menu will
            feature familiar favourites and comforting options to help you
            start your Srinagar adventures well.
          </p>

          <a href="#booking" className="dark-link">
            Ask about breakfast <ArrowRight size={16} />
          </a>
        </div>
      </section>

      {/* LOCATION */}
      <section className="location" id="location">
        <div className="section location-grid">
          <div>
            <div className="section-number">05 / COME FIND US</div>

            <h2>
              Your Kashmir
              <br />
              <em>begins here.</em>
            </h2>

            <p>
              Guilistan Hotel is located in Buchwara, near Dal Gate, Srinagar,
              Jammu & Kashmir.
            </p>

            <div className="address">
              <MapPin size={19} />

              <span>
                Buchwara, Dal Gate
                <br />
                Srinagar, Jammu & Kashmir, India
              </span>
            </div>

            <div className="location-buttons">
              <a
                href="https://maps.app.goo.gl/f7GTjCe7iBPqEWm98"
                target="_blank"
                rel="noreferrer"
                className="button dark-button"
              >
                Open Google Maps
                <ArrowRight size={16} />
              </a>

              <a href="tel:+910000000000" className="button outline-button">
                Contact reception
                <Phone size={16} />
              </a>
            </div>
          </div>

          <div className="map-placeholder">
            <div className="map-pin">
              <MapPin size={27} />
            </div>

            <div className="map-label">
              <strong>Guilistan Hotel</strong>
              <small>Buchwara · Dal Gate · Srinagar</small>
            </div>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer>
        <div className="section footer-grid">
          <div>
            <a href="#home" className="logo">
              <span className="logo-mark">G</span>

              <span className="logo-text">
                <strong>Guilistan</strong>
                <small>Heritage Stay · Srinagar</small>
              </span>
            </a>

            <p>
              A warm, peaceful stay in the heart of Srinagar's Buchwara
              neighbourhood.
            </p>
          </div>

          <div className="footer-links">
            <strong>EXPLORE</strong>
            <a href="#rooms">Rooms</a>
            <a href="#experience">Our story</a>
            <a href="#breakfast">Breakfast</a>
            <a href="#location">Location</a>
          </div>

          <div className="footer-links">
            <strong>CONTACT</strong>
            <a href="tel:+910000000000">Reception</a>
            <a
              href="https://maps.app.goo.gl/f7GTjCe7iBPqEWm98"
              target="_blank"
              rel="noreferrer"
            >
              Directions
            </a>
            <a href="#booking">Make an enquiry</a>
          </div>
        </div>

        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} Guilistan Hotel</span>
          <span>Made for slow mornings and valley days.</span>
        </div>
      </footer>
    </div>
  );
}

function RoomCard({ title, price, description, image, features }) {
  return (
    <motion.article
      className="room-card"
      initial={{ opacity: 0, y: 25 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.6 }}
    >
      <div className="room-image">
        <img src={image} alt={title} />
      </div>

      <div className="room-content">
        <div className="room-header">
          <h3>{title}</h3>

          <div className="price">
            <strong>{price}</strong>
            <small>per night</small>
          </div>
        </div>

        <p>{description}</p>

        <ul>
          {features.map((feature) => (
            <li key={feature}>✓ {feature}</li>
          ))}
        </ul>

        <a href="#booking" className="room-link">
          Enquire about this room
          <ArrowRight size={15} />
        </a>
      </div>
    </motion.article>
  );
}

function Amenity({ icon, title, text }) {
  return (
    <div className="amenity">
      <span>{icon}</span>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}

export default App;