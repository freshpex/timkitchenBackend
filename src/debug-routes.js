// Don't create a new Express app here, just define a function
const printRoutes = (app) => {
  console.log('\n======== REGISTERED ROUTES ========');
  
  if (!app || !app._router) {
    console.log('No routes found or app is not initialized');
    console.log('===================================\n');
    return;
  }
  
  // Get router stack
  const routes = [];
  
  app._router.stack.forEach((middleware) => {
    if (middleware.route) {
      const methods = Object.keys(middleware.route.methods)
        .filter(method => middleware.route.methods[method])
        .join(', ').toUpperCase();
      routes.push(`${methods} ${middleware.route.path}`);
    } else if (middleware.name === 'router') {
      middleware.handle.stack.forEach((handler) => {
        if (handler.route) {
          const path = handler.route.path;
          const methods = Object.keys(handler.route.methods)
            .filter(method => handler.route.methods[method])
            .join(', ').toUpperCase();
            
          // Get the base path from the middleware
          let baseRoute = '';
          if (middleware.regexp) {
            const match = middleware.regexp.toString().match(/^\/\^\\\/([^\\]+)/);
            if (match) {
              baseRoute = '/' + match[1];
            }
          }
            
          routes.push(`${methods} ${baseRoute}${path}`);
        }
      });
    }
  });
  
  routes.forEach((route) => {
    console.log(route);
  });
  
  console.log('===================================\n');
};

module.exports = printRoutes;
