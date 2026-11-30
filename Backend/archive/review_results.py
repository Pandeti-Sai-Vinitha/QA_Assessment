import sqlite3
from collections import defaultdict
from typing import Dict, Any
from config import DB_PATH
import plotly.graph_objs as go
import plotly.offline as pyo
from plotly.subplots import make_subplots
import json
import dash
from dash import dcc, html, Input, Output
import dash_bootstrap_components as dbc
import plotly.colors
import csv

# This script prints a dynamic summary for backend review
# - Dimension % (average of all questions in that dimension)
# - On dimension: all questions with %
# - On question: each choice with %

# Map question IDs to dimensions and question text
QUESTION_DIMENSIONS = {
    'q1': 'Code Generation & Accuracy',
    'q2': 'Code Generation & Accuracy',
    'q3': 'Code Generation & Accuracy',
    'q4': 'Code Generation & Accuracy',
    'q5': 'Testing & Quality Assurance',
    'q6': 'Testing & Quality Assurance',
    'q7': 'Testing & Quality Assurance',
    'q8': 'Testing & Quality Assurance',
    'q9': 'Testing & Quality Assurance',
    'q10': 'Documentation & Knowledge',
    'q11': 'Documentation & Knowledge',
    'q12': 'Documentation & Knowledge',
    'q13': 'Documentation & Knowledge',
    'q14': 'Workflow & Productivity',
    'q15': 'Workflow & Productivity',
    'q16': 'Workflow & Productivity',
    'q17': 'Workflow & Productivity',
    'q18': 'Workflow & Productivity',
    'q19': 'Workflow & Productivity',
}

CHOICE_LABELS = ['A', 'B', 'C', 'D']
# Color palettes
question_colors = plotly.colors.qualitative.Plotly
choice_colors = plotly.colors.qualitative.Set2


def fetch_all_responses():
    conn = sqlite3.connect(DB_PATH)
    c = conn.cursor()
    c.execute("SELECT * FROM responses")
    rows = c.fetchall()
    columns = [desc[0] for desc in c.description]
    conn.close()
    return [dict(zip(columns, row)) for row in rows]


def plot_radar_chart(dimension_scores):
    labels = list(dimension_scores.keys())
    values = [sum(scores) / (len(scores) * 4) * 100 if scores else 0 for scores in dimension_scores.values()]
    # Close the loop for radar
    labels += [labels[0]]
    values += [values[0]]
    fig = go.Figure()
    fig.add_trace(go.Scatterpolar(r=values, theta=labels, fill='toself', name='Dimension Score'))
    fig.update_layout(
        polar=dict(radialaxis=dict(visible=True, range=[0, 100])),
        showlegend=False,
        title="Survey Dimension Scores (%)"
    )
    pyo.plot(fig, filename="survey_radar.html", auto_open=True)


def load_question_texts_from_csv(csv_path):
    question_texts = {}
    with open(csv_path, newline='', encoding='utf-8') as csvfile:
        reader = csv.DictReader(csvfile)
        for row in reader:
            question_texts[row['id']] = row['question']
    return question_texts


def load_choice_texts_from_csv(csv_path):
    choice_texts = {}
    with open(csv_path, newline='', encoding='utf-8') as csvfile:
        reader = csv.DictReader(csvfile)
        for row in reader:
            choice_texts[row['id']] = [row['choice_a'], row['choice_b'], row['choice_c'], row['choice_d']]
    return choice_texts


def plot_interactive_html(dimension_scores, question_scores, choice_counts):
    # Prepare data
    dimensions = list(dimension_scores.keys())
    dim_values = [sum(scores) / (len(scores) * 4) * 100 if scores else 0 for scores in dimension_scores.values()]
    questions_by_dim = {dim: [q for q, d in QUESTION_DIMENSIONS.items() if d == dim] for dim in dimensions}
    question_labels = {qid: qid for qid in QUESTION_DIMENSIONS}
    question_values = {qid: (sum(scores) / (len(scores) * 4) * 100 if scores else 0) for qid, scores in question_scores.items()}
    choice_labels = ['A', 'B', 'C', 'D']
    choice_values = {qid: [choice_counts[qid][label] for label in choice_labels] for qid in question_scores}

    # Load question and choice texts from CSV
    question_texts = load_question_texts_from_csv('../Frontend/questions.csv')
    choice_texts = load_choice_texts_from_csv('../Frontend/questions.csv')

    # Main radar chart (dimensions)
    radar = go.Scatterpolar(
        r=dim_values + [dim_values[0]],
        theta=dimensions + [dimensions[0]],
        fill='toself',
        name='Dimension Score',
        hoverinfo='text',
        text=[f"{dim}: {val:.1f}%" for dim, val in zip(dimensions, dim_values)] + [f"{dimensions[0]}: {dim_values[0]:.1f}%"]
    )

    # Prepare question bar charts for each dimension
    question_bars = {}
    for dim in dimensions:
        qids = questions_by_dim[dim]
        question_bars[dim] = go.Bar(
            x=[question_labels[qid] for qid in qids],
            y=[question_values[qid] for qid in qids],
            name=dim,
            hoverinfo='text',
            text=[f"{qid}: {question_values[qid]:.1f}%" for qid in qids]
        )

    # Prepare choice bar charts for each question
    choice_bars = {}
    for qid in question_scores:
        choice_bars[qid] = go.Bar(
            x=choice_labels,
            y=choice_values[qid],
            name=qid,
            hoverinfo='text',
            text=[f"{label}: {choice_values[qid][i]}" for i, label in enumerate(choice_labels)]
        )

    # Layout with updatemenus for drill-down
    fig = make_subplots(rows=3, cols=1, subplot_titles=("Dimension Scores (Radar)", "Questions in Dimension (Bar)", "Choices for Question (Bar)"))
    fig.add_trace(radar, row=1, col=1)
    # Add all question bars (hidden by default)
    for dim, bar in question_bars.items():
        fig.add_trace(bar, row=2, col=1)
    # Add all choice bars (hidden by default)
    for qid, bar in choice_bars.items():
        fig.add_trace(bar, row=3, col=1)

    # Build updatemenus
    dim_buttons = []
    for i, dim in enumerate(dimensions):
        visible = [True]  # radar always visible
        visible += [j == i for j in range(len(dimensions))]  # question bars
        visible += [False] * len(choice_bars)  # choices hidden
        dim_buttons.append(dict(
            label=dim,
            method='update',
            args=[{'visible': visible},
                  {'title': f"{dim} - Questions"}]
        ))
    # Question buttons
    q_buttons = []
    for i, qid in enumerate(question_scores):
        visible = [True]
        visible += [False] * len(dimensions)
        visible += [j == i for j in range(len(choice_bars))]
        q_buttons.append(dict(
            label=qid,
            method='update',
            args=[{'visible': visible},
                  {'title': f"{qid} - Choices"}]
        ))
    fig.update_layout(
        updatemenus=[
            dict(
                buttons=dim_buttons,
                direction="down",
                showactive=True,
                x=0.0,
                y=1.15,
                xanchor="left",
                yanchor="top"
            ),
            dict(
                buttons=q_buttons,
                direction="down",
                showactive=True,
                x=0.5,
                y=1.15,
                xanchor="left",
                yanchor="top"
            )
        ],
        height=900
    )
    pyo.plot(fig, filename="survey_drilldown.html", auto_open=True)


def run_dash_app(dimension_scores, question_scores, choice_counts):
    app = dash.Dash(__name__, external_stylesheets=[dbc.themes.BOOTSTRAP])
    dimensions = list(dimension_scores.keys())
    dim_values = [sum(scores) / (len(scores) * 4) * 100 if scores else 0 for scores in dimension_scores.values()]
    questions_by_dim = {dim: [q for q, d in QUESTION_DIMENSIONS.items() if d == dim] for dim in dimensions}
    question_labels = {qid: qid for qid in QUESTION_DIMENSIONS}
    question_values = {qid: (sum(scores) / (len(scores) * 4) * 100 if scores else 0) for qid, scores in question_scores.items()}
    choice_labels = ['A', 'B', 'C', 'D']
    choice_values = {qid: [choice_counts[qid][label] for label in choice_labels] for qid in question_scores}

    # Load question and choice texts from CSV
    question_texts = load_question_texts_from_csv('../Frontend/questions.csv')
    choice_texts = load_choice_texts_from_csv('../Frontend/questions.csv')

    app.layout = dbc.Container([
        html.H2("Survey Results Drilldown (Interactive)"),
        dcc.Graph(
            id='dimension-radar',
            figure=go.Figure(
                data=[go.Scatterpolar(
                    r=dim_values + [dim_values[0]],
                    theta=dimensions + [dimensions[0]],
                    fill='toself',
                    name='Dimension Score',
                    hoverinfo='text',
                    text=[f"{dim}: {val:.1f}%" for dim, val in zip(dimensions, dim_values)] + [f"{dimensions[0]}: {dim_values[0]:.1f}%"]
                )],
                layout=go.Layout(
                    polar=dict(radialaxis=dict(visible=True, range=[0, 100])),
                    showlegend=False,
                    title="Dimension Scores (%)"
                )
            )
        ),
        html.Div(id='questions-bar-container'),
        html.Div(id='choices-bar-container'),
    ], fluid=True)

    @app.callback(
        Output('questions-bar-container', 'children'),
        Output('choices-bar-container', 'children'),
        Input('dimension-radar', 'clickData'),
        Input('questions-bar-container', 'children')
    )
    def update_questions_bar(clickData, prev_questions):
        ctx = dash.callback_context
        if not ctx.triggered or not clickData:
            return html.Div("Click a dimension on the radar chart to see questions."), ""
        dim = clickData['points'][0]['theta']
        qids = questions_by_dim[dim]
        bar_fig = go.Figure()
        for i, qid in enumerate(qids):
            bar_fig.add_trace(go.Bar(
                x=[qid],
                y=[question_values[qid]],
                name=qid,
                marker_color=question_colors[i % len(question_colors)],
                hoverinfo='text',
                text=[f"{qid}: {question_values[qid]:.1f}%"]
            ))
        bar_fig.update_layout(
            title=f"Questions in {dim}",
            yaxis=dict(range=[0, 100]),
            barmode='group',
            legend_title="Questions"
        )
        # Legend: one per line
        legend = html.Div([
            html.Strong("Legend:")
        ] + [
            html.Div([
                html.Span(style={"display": "inline-block", "width": "16px", "height": "16px", "backgroundColor": question_colors[i % len(question_colors)], "marginRight": "4px"}),
                html.Span(f"{question_texts.get(qid, qid)}", style={"fontSize": "12px"})
            ], style={"marginBottom": "4px"}) for i, qid in enumerate(qids)
        ], style={"marginTop": "10px"})
        return html.Div([dcc.Graph(id='questions-bar', figure=bar_fig), legend]), ""

    @app.callback(
        Output('choices-bar-container', 'children'),
        Input('questions-bar', 'clickData')
    )
    def update_choices_bar(clickData):
        if not clickData:
            return "Click a question bar to see choice breakdown."
        qid = clickData['points'][0]['x']
        # Get score values for this question from CSV
        import csv
        score_map = {}
        with open('../Frontend/questions.csv', newline='', encoding='utf-8') as csvfile:
            reader = csv.DictReader(csvfile)
            for row in reader:
                if row['id'] == qid:
                    score_map = {
                        int(row['score_a']): row['choice_a'],
                        int(row['score_b']): row['choice_b'],
                        int(row['score_c']): row['choice_c'],
                        int(row['score_d']): row['choice_d'],
                    }
                    break
        # Count how many responses picked each score for this question
        score_counts = {score: 0 for score in score_map}
        for resp in fetch_all_responses():
            score = resp.get(f"{qid}_score")
            if score in score_counts:
                score_counts[score] += 1
        total = sum(score_counts.values())
        bar_fig = go.Figure()
        sorted_scores = sorted(score_map.keys())
        for i, score in enumerate(sorted_scores):
            pct = (score_counts[score] / total * 100) if total else 0
            bar_fig.add_trace(go.Bar(
                x=[f"Score {score}"],
                y=[pct],
                name=f"Score {score}",
                marker_color=choice_colors[i % len(choice_colors)],
                hoverinfo='text',
                text=[f"{pct:.1f}%"]
            ))
        bar_fig.update_layout(
            title=f"Choices for {qid} (by Score)",
            yaxis=dict(range=[0, 100]),
            barmode='group',
            legend_title="Scores"
        )
        # Legend: one per line, with choice text
        legend = html.Div([
            html.Strong("Legend:")
        ] + [
            html.Div([
                html.Span(style={"display": "inline-block", "width": "16px", "height": "16px", "backgroundColor": choice_colors[i % len(choice_colors)], "marginRight": "4px"}),
                html.Span(f"Score {score}: {score_map[score]}", style={"fontSize": "12px"})
            ], style={"marginBottom": "4px"}) for i, score in enumerate(sorted_scores)
        ], style={"marginTop": "10px"})
        return html.Div([dcc.Graph(figure=bar_fig), legend])

    app.run(debug=False)


def summarize_results():
    responses = fetch_all_responses()
    if not responses:
        print("No responses found.")
        return
    dimension_scores = defaultdict(list)
    question_scores = defaultdict(list)
    choice_counts = defaultdict(lambda: defaultdict(int))
    for resp in responses:
        for q in range(1, 20):
            qid = f"q{q}"
            dim = QUESTION_DIMENSIONS[qid]
            score = resp.get(f"{qid}_score")
            answer = resp.get(f"{qid}_answer")
            if score is not None:
                dimension_scores[dim].append(score)
                question_scores[qid].append(score)
            if answer:
                choice_counts[qid][answer] += 1
    print("\n=== Dimension Scores (% of 100) ===")
    for dim, scores in dimension_scores.items():
        avg = sum(scores) / (len(scores) * 4) * 100 if scores else 0
        print(f"{dim}: {avg:.1f}%")
    # Only launch Dash app, do not generate or open any static HTML
    run_dash_app(dimension_scores, question_scores, choice_counts)


if __name__ == "__main__":
    summarize_results()
