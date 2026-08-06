var https = require('https');
var config = require('./config');

var fs = require('fs');

var serviceAccountDir = '/var/run/secrets/kubernetes.io/serviceaccount';

var readToken = fs.readFileSync(serviceAccountDir + '/token', 'utf8').trim();

//The API server presents a certificate signed by the cluster CA, which is mounted alongside the token.
var readCaCert = function readCaCert() {
  try {
    return fs.readFileSync(serviceAccountDir + '/ca.crt');
  }
  catch (err) {
    console.warn("Could not read the cluster CA certificate, falling back to the default trust store: %s", err.message);
    return undefined;
  }
};

var caCert = readCaCert();

//config.k8sROServiceAddress is a 'host:port' pair built from the standard KUBERNETES_SERVICE_* variables.
var splitServiceAddress = function splitServiceAddress(address) {
  var separatorIndex = String(address).lastIndexOf(':');
  if (separatorIndex < 1) {
    return { host: String(address), port: 443 };
  }

  return {
    host: String(address).slice(0, separatorIndex),
    port: Number(String(address).slice(separatorIndex + 1)) || 443
  };
};

//If the API server never responds, the underlying socket has no default timeout, so the
//work loop calling getMongoPods would hang indefinitely without this.
var REQUEST_TIMEOUT_MS = 10000;

var listPods = function listPods(done) {
  var service = splitServiceAddress(config.k8sROServiceAddress);
  var namespace = config.namespace || 'default';
  var callbackCalled = false;

  var callback = function(err, pods) {
    if (callbackCalled) {
      return;
    }
    callbackCalled = true;
    done(err, pods);
  };

  var req = https.request({
    hostname: service.host,
    port: service.port,
    path: '/api/v1/namespaces/' + encodeURIComponent(namespace) + '/pods',
    method: 'GET',
    ca: caCert,
    headers: {
      Authorization: 'Bearer ' + readToken,
      Accept: 'application/json'
    }
  }, function(res) {
    var body = '';
    res.setEncoding('utf8');
    res.on('data', function(chunk) {
      body += chunk;
    });
    res.on('end', function() {
      if (res.statusCode < 200 || res.statusCode > 299) {
        return callback(new Error('Listing pods in namespace ' + namespace + ' failed with status ' + res.statusCode + ': ' + body));
      }

      var parsed;
      try {
        parsed = JSON.parse(body);
      }
      catch (err) {
        return callback(new Error('Could not parse the pod list returned by the Kubernetes API: ' + err.message));
      }

      callback(null, parsed.items || []);
    });
  });

  req.setTimeout(REQUEST_TIMEOUT_MS, function() {
    req.destroy(new Error('Listing pods in namespace ' + namespace + ' timed out after ' + REQUEST_TIMEOUT_MS + 'ms'));
  });

  req.on('error', function(err) {
    callback(err);
  });

  req.end();
};

var getMongoPods = function getPods(done) {
  listPods(function (err, pods) {
    if (err) {
      return done(err);
    }
    var labels = config.mongoPodLabelCollection;
    var results = [];
    for (var i in pods) {
      var pod = pods[i];
      if (podContainsLabels(pod, labels)) {
        results.push(pod);
      }
    }

    done(null, results);
  });
};

var podContainsLabels = function podContainsLabels(pod, labels) {
  if (!pod.metadata || !pod.metadata.labels) return false;

  for (var i in labels) {
    var kvp = labels[i];
    if (!pod.metadata.labels[kvp.key] || pod.metadata.labels[kvp.key] != kvp.value) {
      return false;
    }
  }

  return true;
};

module.exports = {
  getMongoPods: getMongoPods
};
