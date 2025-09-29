(() => {
  const DEVICE = { PHONE: 'phone', TABLET: 'tablet', DESKTOP: 'desktop' };
  let lastDevice = null;

  const getDevice = () => {
    const w = window.innerWidth;
    if (w >= 1024) return DEVICE.DESKTOP;
    if (w >= 600) return DEVICE.TABLET;
    return DEVICE.PHONE;
  };

  const setVideoSource = (video) => {
    const device = getDevice();
    const desiredSrc = video.dataset[device];
    if (!desiredSrc) return;
    const absoluteDesired = new URL(desiredSrc, window.location.href).href;
    if (video.src !== absoluteDesired) {
      video.src = desiredSrc;
      video.load();
    }
  };

  const setAllSources = () => {
    document.querySelectorAll('video.video').forEach(setVideoSource);
  };

  // Debounce helper
  const debounce = (fn, delay = 150) => {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(null, args), delay);
    };
  };

  // Preload observer to bump videos near viewport to preload=auto
  const preloadObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const video = entry.target;
      if (entry.isIntersecting) {
        if (video.preload !== 'auto') {
          video.preload = 'auto';
          // Ensure metadata/duration is available
          if (video.readyState < 1) video.load();
        }
      }
    }
  }, { root: null, rootMargin: '150% 0px', threshold: 0.01 });

  // Scroll scrubbing for Page 2
  const scrubSections = [];
  let ticking = false;

  const setupScrubbing = () => {
    // Find scrub sections
    document.querySelectorAll('.scrub-section[data-scrub="true"]').forEach(section => {
      const video = section.querySelector('video[data-behavior="scrub"]');
      if (video) {
        scrubSections.push({ section, video });
      }
    });

    // Add smooth scroll listener
    if (scrubSections.length > 0) {
      window.addEventListener('scroll', () => {
        if (!ticking) {
          requestAnimationFrame(handleScrubScroll);
          ticking = true;
        }
      }, { passive: true });
    }
  };

  const handleScrubScroll = () => {
    scrubSections.forEach(({ section, video }) => {
      const rect = section.getBoundingClientRect();
      const sectionHeight = section.offsetHeight;
      const viewportHeight = window.innerHeight;
      
      // Calculate scroll progress through the section
      const scrollStart = -rect.top;
      const scrollRange = sectionHeight - viewportHeight;
      const progress = Math.max(0, Math.min(1, scrollStart / scrollRange));
      
      // Update video time based on scroll progress with smooth interpolation
      if (video.duration && video.readyState >= 2) {
        const targetTime = progress * video.duration;
        
        // Smooth scrubbing - only update if difference is significant
        const timeDiff = Math.abs(video.currentTime - targetTime);
        if (timeDiff > 0.05) {
          video.currentTime = targetTime;
        }
        
        // Ensure video is paused during scrubbing
        if (!video.paused) {
          video.pause();
        }
      }
    });
    
    ticking = false;
  };

  // Smart sticky header: hide on scroll down and show on scroll up
  const initSmartHeader = () => {
    const header = document.querySelector('.glass-header');
    if (!header) return;
    let lastY = window.scrollY;
    let tickingHeader = false;
    const update = () => {
      const y = window.scrollY;
      const goingDown = y > lastY;
      const nearTop = y < 20;
      lastY = y;
      const shouldHide = goingDown && !nearTop;
      header.classList.toggle('glass-header--hidden', shouldHide);
      tickingHeader = false;
    };
    window.addEventListener('scroll', () => {
      if (!tickingHeader) {
        requestAnimationFrame(update);
        tickingHeader = true;
      }
    }, { passive: true });
  };

  // Mobile navigation toggle
  const initMobileNav = () => {
    const header = document.querySelector('.glass-header');
    const toggle = document.querySelector('.nav-toggle');
    if (!header || !toggle) return;

    const close = () => {
      header.classList.remove('is-open');
      toggle.setAttribute('aria-expanded', 'false');
    };

    toggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = !header.classList.contains('is-open');
      header.classList.toggle('is-open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });

    // Close on nav item click
    header.querySelectorAll('.nav-item').forEach(item => {
      item.addEventListener('click', close);
    });

    // Close when clicking outside the header
    document.addEventListener('click', (e) => {
      if (!header.contains(e.target)) close();
    });
  };

  // Universal premium video controller
  // Behaviors: once (freeze on last frame), loop
  // Config via data attributes on <video>:
  // - data-behavior="once" | "loop" | "scrub"
  // - data-freeze="true" (for once behavior)
  // - data-autoplay-threshold="0.6" (optional; default 0.6 for once, 0.8 for loop)

  const behaviorState = new WeakMap();

  const visibilityObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const video = entry.target;
      const behavior = (video.dataset.behavior || 'once').toLowerCase();
      
      // Skip scrub videos - they're handled by scroll listener
      if (behavior === 'scrub') continue;
      
      const defaultThreshold = behavior === 'loop' ? 0.8 : 0.6;
      const threshold = Math.min(1, Math.max(0, parseFloat(video.dataset.autoplayThreshold || defaultThreshold)));
      const state = behaviorState.get(video) || { playedOnce: false };

      if (entry.intersectionRatio >= threshold) {
        if (behavior === 'loop') {
          video.loop = true;
        }
        if (behavior !== 'once' || !state.playedOnce) {
          try {
            if (video.preload !== 'auto') video.preload = 'auto';
            if (video.readyState < 2) video.load();
            video.play().catch(() => {});
          } catch (e) {}
        }
      } else {
        // Pause when not visible enough
        if (behavior === 'loop' || (behavior === 'once' && !state.playedOnce)) {
          try { video.pause(); } catch (e) {}
        }
      }
    }
  }, { threshold: [0, 0.1, 0.6, 0.8, 1] });

  // Attach ended handlers for freeze-once and observe visibility for all videos
  const initVideoBehaviors = () => {
    document.querySelectorAll('video.video').forEach(video => {
      const behavior = (video.dataset.behavior || 'once').toLowerCase();
      
      // Skip scrub videos for intersection observer
      if (behavior !== 'scrub') {
        behaviorState.set(video, { playedOnce: false });

        if (behavior === 'once') {
          video.addEventListener('ended', () => {
            const s = behaviorState.get(video) || { playedOnce: false };
            s.playedOnce = true;
            behaviorState.set(video, s);
            try {
              video.pause();
              const wantsFreeze = video.dataset.freeze === 'true' || video.hasAttribute('data-freeze');
              if (wantsFreeze && Number.isFinite(video.duration) && video.duration > 0) {
                video.currentTime = Math.max(video.duration - 0.001, 0);
              }
            } catch (e) {}
          });
        }

        visibilityObserver.observe(video);
      }
    });
  };

  // Source setup on load and when device bucket changes
  const handleResize = () => {
    const d = getDevice();
    if (d !== lastDevice) {
      lastDevice = d;
      setAllSources();
    }
  };

  window.addEventListener('resize', debounce(handleResize, 150));
  window.addEventListener('orientationchange', debounce(handleResize, 150));

  // Initialize
  window.addEventListener('DOMContentLoaded', () => {
    lastDevice = getDevice();
    setAllSources();

    // Observe all videos for preloading boost
    document.querySelectorAll('video.video').forEach(v => preloadObserver.observe(v));

    // Initialize universal video behaviors
    initVideoBehaviors();

    // Setup scroll scrubbing
    setupScrubbing();

    // Initialize smart sticky header
    initSmartHeader();

    // Initialize mobile navigation
    initMobileNav();

    // Initialize navigation
    initNavigation();
  });
})();

// Navigation functionality
const initNavigation = () => {
  const navItems = document.querySelectorAll('.nav-item');
  const sections = document.querySelectorAll('.section');
  
  // Navigation click handlers
  navItems.forEach(item => {
    item.addEventListener('click', () => {
      const targetId = item.dataset.target;
      const targetSection = document.getElementById(targetId);
      if (targetSection) {
        targetSection.scrollIntoView({ 
          behavior: 'smooth',
          block: 'start'
        });
      }
    });
  });
  
  // Active section observer
  const navObserver = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        const sectionId = entry.target.id;
        
        // Remove active class from all nav items
        navItems.forEach(item => item.classList.remove('active'));
        
        // Add active class to current section's nav item
        const activeNavItem = document.querySelector(`[data-target="${sectionId}"]`);
        if (activeNavItem) {
          activeNavItem.classList.add('active');
        }
      }
    });
  }, {
    root: null,
    rootMargin: '-20% 0px -60% 0px',
    threshold: 0.1
  });
  
  // Observe all sections
  sections.forEach(section => {
    navObserver.observe(section);
  });
  
  // Footer link handlers (only intercept hash links for section navigation)
  const footerLinks = document.querySelectorAll('.footer-link[href^="#"]');
  footerLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const targetId = link.getAttribute('href').substring(1);
      const targetSection = document.getElementById(targetId);
      if (targetSection) {
        targetSection.scrollIntoView({ 
          behavior: 'smooth',
          block: 'start'
        });
      }
    });
  });
};


