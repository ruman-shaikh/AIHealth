"""Internal stateless inference service. No accounts, storage, or public ports."""
from flask import Flask, abort, jsonify, request
from MLServer import train


def create_app(bundle):
    app = Flask(__name__)
    app.config["MAX_CONTENT_LENGTH"] = 32768

    @app.get("/health")
    def health():
        return {"ready": len(bundle) == 4}

    @app.get("/models")
    def catalog():
        return jsonify({name: model.info for name, model in bundle.items()})

    @app.post("/predict/<task>")
    def predict(task):
        if task not in bundle:
            abort(404)
        values = request.get_json(silent=True)
        if not isinstance(values, dict):
            abort(400)
        return jsonify(bundle[task].predict(values))

    return app


def build():
    return create_app(train())


if __name__ == "__main__":
    build().run(port=5050)
